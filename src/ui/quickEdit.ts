// Visual edit's source edits: find the picked element's JSX in its file and change it there. A
// real parser (@babel/parser, with JSX and TypeScript) finds the element; magic-string swaps only
// the characters an edit is about, so the rest of the file keeps its formatting. An edit that
// can't be made safely (a className built at run time, text from props) says why instead, and
// the design panel offers the agent. Pure, so it is tested on its own (scripts/quickEdit.test.mjs).
import { parse } from "@babel/parser";
import MagicString from "magic-string";

/** The few fields of Babel's nodes this reads. */
type Node = {
  type: string;
  start: number;
  end: number;
  loc: { start: { line: number; column: number }; end: { line: number; column: number } };
  [key: string]: unknown;
};
type Any = Node & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Why an edit can't be written straight into the source. The panel words these for people. */
export type EditError =
  | "not-found" // the element isn't in the file (the file changed, or the pick was wrong)
  | "changed" // the element's text or classes in the source no longer match the page
  | "dynamic-class" // className is built at run time
  | "dynamic-text" // the text comes from a prop, a variable or a mix of elements
  | "dynamic-attr" // the attribute is an expression
  | "empty"; // text can't be emptied from here

export type Edit = { code: string; /** where the change starts */ at: number; /** how much longer the file got */ delta: number };
export type EditResult = Edit | { error: EditError };

export type ClassSource =
  | { kind: "literal" | "call" | "none"; value: string; forwards: boolean }
  | { kind: "dynamic"; forwards: boolean };
export type TextSource = { kind: "text" | "literal"; value: string } | { kind: "dynamic" | "none" };

export type ElementInfo = {
  start: number;
  name: string;
  line: number;
  classes: ClassSource;
  text: TextSource;
  /** Static string attributes; null for one written as an expression. */
  attrs: Record<string, string | null>;
  /** Inside a `.map(...)`: one edit changes every copy on the page. */
  repeated: boolean;
};

const SKIP = new Set(["loc", "extra", "start", "end", "range", "leadingComments", "trailingComments", "innerComments", "comments", "tokens"]);
/** Helpers that join class names; their string arguments are always applied. */
const CLASS_HELPERS = new Set(["cn", "clsx", "cx", "classNames", "classnames", "twMerge", "twJoin"]);

let cache: { code: string; ast: Any | null } | null = null;

/** The file's syntax tree, or null when it doesn't parse. The last one is kept: edits come in bursts. */
export function parseSource(code: string): Any | null {
  if (cache?.code === code) return cache.ast;
  let ast: Any | null = null;
  try {
    ast = parse(code, { sourceType: "module", plugins: ["jsx", "typescript"], errorRecovery: true }).program as unknown as Any;
  } catch {
    ast = null;
  }
  cache = { code, ast };
  return ast;
}

/** Calls `fn` on every node below `root`, with the nodes above it (outermost first). */
function walk(root: Any, fn: (node: Any, parents: Any[]) => void, parents: Any[] = []) {
  fn(root, parents);
  parents.push(root);
  for (const key in root) {
    if (SKIP.has(key)) continue;
    const v = root[key];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === "string") walk(c, fn, parents); }
    else if (v && typeof v === "object" && typeof v.type === "string") walk(v, fn, parents);
  }
  parents.pop();
}

/** `h1`, `Button`, `motion.div`, `svg:path`. */
function nameOf(n: Any | undefined): string {
  if (!n) return "";
  if (n.type === "JSXIdentifier") return n.name;
  if (n.type === "JSXMemberExpression") return `${nameOf(n.object)}.${nameOf(n.property)}`;
  if (n.type === "JSXNamespacedName") return `${n.namespace.name}:${n.name.name}`;
  return "";
}

function elements(code: string): { node: Any; parents: Any[] }[] {
  const ast = parseSource(code);
  if (!ast) return [];
  const out: { node: Any; parents: Any[] }[] = [];
  walk(ast, (node, parents) => { if (node.type === "JSXElement") out.push({ node, parents: parents.slice() }); });
  return out;
}

function elementAt(code: string, start: number) {
  return elements(code).find((e) => e.node.start === start) ?? null;
}

/**
 * The start of the JSX element at `line` and `col` (as React's source stacks give them: lines
 * from 1, the column from 0 or 1, it varies). `names` are the tag or component names the element
 * may have; one on that line with a matching name wins, nearest the column.
 */
export function locateAt(code: string, line: number, col: number | undefined, names: string[]): number | null {
  const all = elements(code);
  const named = (e: { node: Any }) => !names.length || names.includes(nameOf(e.node.openingElement.name));
  const onLine = all.filter((e) => e.node.loc.start.line === line && named(e));
  if (onLine.length) {
    if (col === undefined || onLine.length === 1) return onLine[0].node.start;
    const best = onLine.reduce((a, b) => (Math.abs(b.node.loc.start.column - col) < Math.abs(a.node.loc.start.column - col) ? b : a));
    return best.node.start;
  }
  // A frame that points into the element (at its name, or a line below the `<`): the innermost one around it.
  let hit: Any | null = null;
  for (const e of all) {
    const s = e.node.loc.start, end = e.node.loc.end;
    if (!named(e) || s.line > line || end.line < line) continue;
    if (!hit || e.node.start >= hit.start) hit = e.node;
  }
  return hit?.start ?? null;
}

/** What is known about the element on the page, to find its JSX when the source maps can't say. */
export type DomProbe = {
  tag: string;
  classes: string;
  /** The element's own text, when it is one text node. */
  text?: string;
  id?: string;
  attrs?: Record<string, string>;
  /** The component that made it, when React says (server components too). */
  component?: string;
};

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The one JSX element across `files` that matches the page's element: the same tag, static
 * classes all on the element, and its text and attributes where they are written out. Null when
 * nothing matches or two match equally well.
 */
export function findByDom(files: { path: string; text: string }[], probe: DomProbe): { path: string; start: number } | null {
  const domClasses = new Set(words(probe.classes));
  let best: { path: string; start: number; score: number } | null = null;
  let tie = false;
  for (const f of files) {
    const defines = probe.component ? new RegExp(`\\b(function|const|let|class)\\s+${probe.component}\\b`).test(f.text) : false;
    for (const { node } of elements(f.text)) {
      if (nameOf(node.openingElement.name) !== probe.tag) continue;
      const info = infoOf(f.text, node, []);
      let score = 0;
      if (info.classes.kind === "literal" || info.classes.kind === "call") {
        const own = words(info.classes.value);
        if (own.some((c) => !domClasses.has(c))) continue;
        if (own.length) score += own.length === domClasses.size && info.classes.kind === "literal" ? 4 : 2;
      } else if (info.classes.kind === "none" && domClasses.size) continue;
      if (info.text.kind === "text" || info.text.kind === "literal") {
        if (squash(info.text.value) !== squash(probe.text ?? "")) continue;
        score += 3;
      }
      for (const [k, v] of Object.entries({ ...(probe.attrs ?? {}), ...(probe.id ? { id: probe.id } : {}) })) {
        const own = info.attrs[k];
        if (typeof own !== "string") continue;
        if (own !== v) { score = -1; break; }
        score += 2;
      }
      if (score < 3) continue;
      if (defines) score += 1;
      if (!best || score > best.score) { best = { path: f.path, start: node.start, score }; tie = false; }
      else if (score === best.score) tie = true;
    }
  }
  return best && !tie ? { path: best.path, start: best.start } : null;
}

function attrOf(node: Any, name: string): Any | undefined {
  return (node.openingElement.attributes as Any[]).find((a) => a.type === "JSXAttribute" && nameOf(a.name) === name);
}

/** A string literal, or a template with nothing interpolated, as its value. */
function staticString(n: Any | undefined): string | null {
  if (!n) return null;
  if (n.type === "StringLiteral") return n.value;
  if (n.type === "TemplateLiteral" && !n.expressions.length) return n.quasis[0]?.value.cooked ?? null;
  if (n.type === "JSXExpressionContainer") return staticString(n.expression);
  return null;
}

/** Whether the expression passes on a `className` prop (`className`, `props.className`). */
function forwardsClassName(n: Any): boolean {
  let found = false;
  walk(n, (x) => {
    if ((x.type === "Identifier" && x.name === "className") || (x.type === "MemberExpression" && x.property?.name === "className")) found = true;
  });
  return found;
}

/** The literal holding the element's static classes: the attribute's own, or a class helper's string argument. */
function classLiteral(node: Any): { lit: Any | null; kind: ClassSource["kind"]; forwards: boolean } {
  const attr = attrOf(node, "className");
  if (!attr) return { lit: null, kind: "none", forwards: false };
  const v = attr.value as Any | null;
  if (!v) return { lit: null, kind: "dynamic", forwards: false };
  if (staticString(v) !== null) return { lit: v.type === "JSXExpressionContainer" ? v.expression : v, kind: "literal", forwards: false };
  const e = v.type === "JSXExpressionContainer" ? (v.expression as Any) : null;
  const forwards = !!e && forwardsClassName(e);
  if (e?.type === "CallExpression" && e.callee.type === "Identifier" && CLASS_HELPERS.has(e.callee.name)) {
    const lit = (e.arguments as Any[]).find((a) => staticString(a) !== null);
    if (lit) return { lit, kind: "call", forwards };
  }
  return { lit: null, kind: "dynamic", forwards };
}

/** The element's children that matter: whitespace between tags is not one. */
const children = (node: Any) => (node.children as Any[]).filter((c) => !(c.type === "JSXText" && !c.value.trim()) && !(c.type === "JSXExpressionContainer" && c.expression.type === "JSXEmptyExpression"));

function textSource(node: Any): { source: TextSource; child: Any | null } {
  const kids = children(node);
  if (!kids.length) return { source: { kind: "none" }, child: null };
  if (kids.length > 1) return { source: { kind: "dynamic" }, child: null };
  const c = kids[0];
  if (c.type === "JSXText") return { source: { kind: "text", value: squash(c.value) }, child: c };
  if (c.type === "JSXExpressionContainer") {
    const s = staticString(c.expression);
    if (s !== null) return { source: { kind: "literal", value: s }, child: c.expression };
  }
  return { source: { kind: "dynamic" }, child: null };
}

function infoOf(code: string, node: Any, parents: Any[]): ElementInfo {
  const c = classLiteral(node);
  const classes: ClassSource = c.kind === "dynamic" ? { kind: "dynamic", forwards: c.forwards } : { kind: c.kind, value: c.lit ? staticString(c.lit) ?? "" : "", forwards: c.forwards };
  const attrs: Record<string, string | null> = {};
  for (const a of node.openingElement.attributes as Any[]) {
    if (a.type !== "JSXAttribute") continue;
    const k = nameOf(a.name);
    attrs[k] = a.value ? staticString(a.value) : "";
  }
  const repeated = parents.some((p) => p.type === "CallExpression" && p.callee.type === "MemberExpression" && ["map", "flatMap"].includes(p.callee.property?.name));
  return { start: node.start, name: nameOf(node.openingElement.name), line: node.loc.start.line, classes, text: textSource(node).source, attrs, repeated };
}

/** What the source says about the element starting at `start`, or null when there isn't one. */
export function inspectAt(code: string, start: number): ElementInfo | null {
  const e = elementAt(code, start);
  return e ? infoOf(code, e.node, e.parents) : null;
}

/** `value` as a literal in the quote style of `lit`. JSX attribute strings have no escapes. */
function literal(value: string, lit: Any, inAttr: boolean): string | null {
  const raw = (lit.extra as { raw?: string } | undefined)?.raw;
  if (lit.type === "TemplateLiteral") return "`" + value.replace(/[\\`]|\$\{/g, (m) => "\\" + m) + "`";
  const q = raw?.[0] === "'" ? "'" : '"';
  if (inAttr) return value.includes(q) ? null : q + value + q;
  if (q === '"') return JSON.stringify(value);
  return "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n") + "'";
}

function done(s: MagicString, before: string, at: number): Edit {
  const code = s.toString();
  return { code, at, delta: code.length - before.length };
}

/**
 * Sets the element's static classes to `fn(current)`. A plain className is rewritten, a class
 * helper's (cn, clsx) first string is, and an element without one gets one. A className made at
 * run time is left to the agent.
 */
export function setClasses(code: string, start: number, fn: (current: string) => string): EditResult {
  const e = elementAt(code, start);
  if (!e) return { error: "not-found" };
  const { node } = e;
  const c = classLiteral(node);
  const s = new MagicString(code);
  if (c.kind === "dynamic") return { error: "dynamic-class" };
  if (c.kind === "none") {
    const next = squash(fn(""));
    if (!next) return { error: "changed" };
    const open = node.openingElement as Any;
    const after = (open.typeArguments ?? open.typeParameters ?? open.name) as Any;
    s.appendLeft(after.end, ` className=${next.includes('"') ? `{${JSON.stringify(next)}}` : `"${next}"`}`);
    return done(s, code, after.end);
  }
  const lit = c.lit!;
  const next = squash(fn(staticString(lit) ?? ""));
  const attr = attrOf(node, "className")!;
  if (!next && c.kind === "literal") {
    // Nothing left: the attribute goes, with the space before it.
    let from = attr.start;
    while (from > 0 && /[ \t]/.test(code[from - 1])) from--;
    if (/\n/.test(code[from - 1] ?? "")) from = attr.start;
    s.remove(from, attr.end);
    return done(s, code, from);
  }
  const inAttr = attr.value === lit;
  const text = literal(next, lit, inAttr);
  if (text === null) return { error: "dynamic-class" };
  s.overwrite(lit.start, lit.end, text);
  return done(s, code, lit.start);
}

/** Text that JSX would read as code or an entity goes in as a string expression. */
const jsxText = (t: string) => (/[{}<>&]/.test(t) ? `{${JSON.stringify(t)}}` : t);

/**
 * Replaces the element's text, when the source writes it out: `<h1>Hi</h1>` or `<h1>{"Hi"}</h1>`.
 * `from` is the text on the page, to check it is still the same text.
 */
export function setText(code: string, start: number, from: string, to: string): EditResult {
  const e = elementAt(code, start);
  if (!e) return { error: "not-found" };
  const next = squash(to);
  if (!next) return { error: "empty" };
  const { source, child } = textSource(e.node);
  if (source.kind === "dynamic" || source.kind === "none" || !child) return { error: "dynamic-text" };
  if (squash((source as { value: string }).value) !== squash(from)) return { error: "changed" };
  const s = new MagicString(code);
  if (child.type === "JSXText") {
    const raw = code.slice(child.start, child.end);
    const lead = raw.match(/^\s*/)![0], trail = raw.match(/\s*$/)![0];
    s.overwrite(child.start + lead.length, child.end - trail.length, jsxText(next));
    return done(s, code, child.start);
  }
  s.overwrite(child.start, child.end, literal(next, child, false)!);
  return done(s, code, child.start);
}

/** Sets (or, with null, removes) a string attribute such as src or alt. */
export function setAttr(code: string, start: number, name: string, value: string | null): EditResult {
  const e = elementAt(code, start);
  if (!e) return { error: "not-found" };
  const attr = attrOf(e.node, name);
  const s = new MagicString(code);
  if (!attr) {
    if (value === null) return done(s, code, start);
    const open = e.node.openingElement as Any;
    const last = ((open.attributes as Any[]).at(-1) ?? open.typeArguments ?? open.typeParameters ?? open.name) as Any;
    s.appendLeft(last.end, ` ${name}=${JSON.stringify(value)}`);
    return done(s, code, last.end);
  }
  if (value === null) {
    let from = attr.start;
    while (from > 0 && /[ \t]/.test(code[from - 1])) from--;
    s.remove(from, attr.end);
    return done(s, code, from);
  }
  const v = attr.value as Any | null;
  const lit = v?.type === "JSXExpressionContainer" ? v.expression : v;
  if (!v || !lit || staticString(lit) === null) return { error: "dynamic-attr" };
  // src="…" stays a plain string unless the value has its quote in it; {"…"} keeps its braces.
  if (v === lit) s.overwrite(v.start, v.end, literal(value, v, true) ?? `{${JSON.stringify(value)}}`);
  else s.overwrite(lit.start, lit.end, literal(value, lit, false)!);
  return done(s, code, attr.start);
}

/**
 * The fallback for a text edit when the element's own JSX doesn't write the text: the one place
 * across `files` (the element's source and the components around it) that does, as JSX text or a
 * string literal, such as an item in a list of data. Null when it is nowhere, or in more than one
 * place, or the text is unchanged.
 */
export function planTextEdit(files: { path: string; text: string }[], oldText: string, newText: string): { path: string; text: string } | null {
  const from = squash(oldText);
  const to = squash(newText);
  if (!from || !to || from === to) return null;
  let hit: { path: string; code: string; node: Any; inJsx: boolean } | null = null;
  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    const ast = parseSource(f.text);
    if (!ast) continue;
    let many = false;
    walk(ast, (node, parents) => {
      const parent = parents.at(-1);
      let match = false;
      if (node.type === "JSXText") match = squash(node.value) === from;
      else if (node.type === "StringLiteral" || (node.type === "TemplateLiteral" && !node.expressions.length)) {
        const skip = !parent || /^(JSXAttribute|Import|Export|TS)/.test(parent.type) || (parent.type === "ObjectProperty" && parent.key === node) || parent.type === "Directive";
        match = !skip && squash(staticString(node) ?? "") === from;
      }
      if (!match) return;
      if (hit) many = true;
      else hit = { path: f.path, code: f.text, node, inJsx: node.type === "JSXText" || parent?.type === "JSXExpressionContainer" };
    });
    if (many) return null;
  }
  if (!hit) return null;
  const { path, code, node } = hit as { path: string; code: string; node: Any };
  const s = new MagicString(code);
  if (node.type === "JSXText") {
    const raw = code.slice(node.start, node.end);
    const lead = raw.match(/^\s*/)![0], trail = raw.match(/\s*$/)![0];
    s.overwrite(node.start + lead.length, node.end - trail.length, jsxText(to));
  } else {
    s.overwrite(node.start, node.end, literal(to, node, false)!);
  }
  return { path, text: s.toString() };
}
