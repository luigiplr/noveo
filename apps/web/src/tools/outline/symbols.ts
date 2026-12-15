// code_outline's reading of a syntax tree (../outline.ts): a file's imports and its declarations,
// each as its first line of code (the signature, up to the body) with a line number. tree-sitter
// parses (./parse.ts loads it); this walks the tree by node type for each language. Only type
// imports, so scripts/code-outline.test.mjs runs it in Node against the same grammars.
import type { Language, Node, Parser } from "web-tree-sitter";

/** The grammars ./parse.ts loads, by their file names in @vscode/tree-sitter-wasm. */
export type Grammar = "typescript" | "tsx" | "javascript" | "css" | "php" | "python";
export type Lang = Grammar | "json";

/**
 * Each language's grammar. JSON is read with JavaScript's, as an object in parentheses: that also
 * takes tsconfig's comments and trailing commas, and saves a grammar.
 */
export const GRAMMAR: Record<Lang, Grammar> = { typescript: "typescript", tsx: "tsx", javascript: "javascript", css: "css", php: "php", python: "python", json: "javascript" };

const EXT: Record<string, Lang> = {
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  // JavaScript's grammar parses JSX too.
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  css: "css", php: "php", py: "python", json: "json",
};

/** The language of a file, by its extension; undefined for one there's no outline for. */
export function langOf(path: string): Lang | undefined {
  const dot = path.lastIndexOf(".");
  return dot > path.lastIndexOf("/") ? EXT[path.slice(dot + 1).toLowerCase()] : undefined;
}

/** A declaration: its 1-based line, how deep it sits (0 top level, 1 a class's member), its name and its signature. */
export type Sym = { line: number; depth: number; name: string; text: string };
export type FileOutline = { imports: string[]; symbols: Sym[] };

const SIG_MAX = 120;
const clip = (s: string, max = SIG_MAX) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Collects one file's outline. */
class Walk {
  imports: string[] = [];
  symbols: Sym[] = [];
  readonly src: string;
  constructor(src: string) {
    this.src = src;
  }

  /** Adds `node`'s signature: its text from `from` (an export or decorator around it) up to `body`. */
  add(node: Node, depth: number, opts: { from?: Node; body?: Node | null; name?: string; tail?: string } = {}) {
    const start = (opts.from ?? node).startIndex;
    // A signature is shown clipped anyway: no need to copy all of a long type or a big call.
    const end = Math.min(opts.body ? opts.body.startIndex : node.endIndex, start + 1000);
    // Up to the body, less what opens it: `{`, Python's `:`, the `=` before a value (an arrow's `=>` stays).
    const text = clip(this.src.slice(start, end).replace(/(\s*[{:=])*\s*$/, "") + (opts.tail ?? ""));
    if (!text) return;
    const name = opts.name ?? node.childForFieldName("name")?.text ?? text;
    this.symbols.push({ line: (opts.from ?? node).startPosition.row + 1, depth, name, text });
  }
}

const unquote = (s: string) => s.replace(/^["'`]|["'`]$/g, "");

// --- TypeScript and JavaScript ---

const FUNCTION_VALUES = new Set(["arrow_function", "function_expression", "function", "generator_function"]);

/** The function in a declarator's value: itself, or one wrapped in a call (memo, forwardRef, …). */
function functionIn(value: Node | null): Node | null {
  if (!value) return null;
  if (FUNCTION_VALUES.has(value.type)) return value;
  if (value.type === "call_expression") return value.childForFieldName("arguments")?.namedChildren.find((a) => FUNCTION_VALUES.has(a.type)) ?? null;
  return null;
}

function jsStatements(w: Walk, nodes: Node[], depth: number) {
  for (const node of nodes) {
    switch (node.type) {
      case "import_statement": {
        const from = node.childForFieldName("source");
        if (from) w.imports.push(unquote(from.text));
        break;
      }
      case "export_statement": {
        const decl = node.childForFieldName("declaration");
        const value = node.childForFieldName("value");
        if (decl) jsDeclaration(w, decl, depth, node);
        else if (value && (FUNCTION_VALUES.has(value.type) || value.type === "class")) w.add(value, depth, { from: node, body: value.childForFieldName("body"), name: "default" });
        else w.add(node, depth, { name: node.namedChildren.map((c) => c.text).join(" ") });
        break;
      }
      case "ambient_declaration": {
        const inner = node.namedChildren[0];
        if (inner) jsDeclaration(w, inner, depth, node);
        break;
      }
      case "expression_statement": {
        const e = node.namedChildren[0];
        if (e?.type === "internal_module") jsDeclaration(w, e, depth, node);
        // CommonJS exports.
        else if (e?.type === "assignment_expression" && /^(module\.)?exports\b/.test(e.childForFieldName("left")?.text ?? "")) w.add(e, depth, { body: e.childForFieldName("right"), tail: " = …" });
        break;
      }
      default:
        jsDeclaration(w, node, depth);
    }
  }
}

function jsDeclaration(w: Walk, decl: Node, depth: number, from?: Node) {
  const exported = from?.type === "export_statement";
  switch (decl.type) {
    case "function_declaration":
    case "generator_function_declaration":
    case "function_signature":
      w.add(decl, depth, { from, body: decl.childForFieldName("body") });
      break;
    case "class_declaration":
    case "abstract_class_declaration": {
      const body = decl.childForFieldName("body");
      w.add(decl, depth, { from, body });
      if (body) jsMembers(w, body.namedChildren, depth + 1);
      break;
    }
    case "interface_declaration":
    case "enum_declaration":
      w.add(decl, depth, { from, body: decl.childForFieldName("body") });
      break;
    case "type_alias_declaration":
      w.add(decl, depth, { from });
      break;
    case "module":
    case "internal_module": {
      const body = decl.childForFieldName("body");
      w.add(decl, depth, { from, body });
      if (body) jsStatements(w, body.namedChildren, depth + 1);
      break;
    }
    case "lexical_declaration":
    case "variable_declaration": {
      let first = true;
      for (const d of decl.namedChildren) {
        if (d.type !== "variable_declarator") continue;
        const name = d.childForFieldName("name");
        const value = d.childForFieldName("value");
        const fn = functionIn(value);
        // Plain values only when exported (config, metadata, a schema); a local constant is noise.
        if (name?.type === "identifier" && (fn || exported)) {
          const at = first ? from ?? decl : d;
          if (fn) w.add(d, depth, { from: at, body: fn.childForFieldName("body"), name: name.text });
          else w.add(d, depth, { from: at, body: value, name: name.text, tail: value ? ` = ${short(value)}` : "" });
        }
        first = false;
      }
      break;
    }
  }
}

/** A value in a few characters: `{…}`, `[…]`, or its text when short. */
function short(value: Node): string {
  if (value.type === "object") return "{…}";
  if (value.type === "array") return "[…]";
  return clip(value.text, 40);
}

function jsMembers(w: Walk, members: Node[], depth: number) {
  for (const m of members) {
    if (m.type === "method_definition" || m.type === "method_signature" || m.type === "abstract_method_signature") w.add(m, depth, { body: m.childForFieldName("body") });
    else if (m.type === "public_field_definition") {
      const fn = functionIn(m.childForFieldName("value"));
      if (fn) w.add(m, depth, { body: fn.childForFieldName("body") });
    }
  }
}

// --- Python ---

function pyStatements(w: Walk, nodes: Node[], depth: number) {
  for (const node of nodes) {
    if (node.type === "import_statement" || node.type === "import_from_statement") {
      const mod = node.childForFieldName("module_name") ?? node.childForFieldName("name");
      if (mod) w.imports.push(mod.text);
      continue;
    }
    const def = node.type === "decorated_definition" ? node.childForFieldName("definition") : node;
    if (def?.type !== "function_definition" && def?.type !== "class_definition") continue;
    const body = def.childForFieldName("body");
    w.add(def, depth, { from: node, body });
    if (def.type === "class_definition" && body && depth === 0) pyStatements(w, body.namedChildren, depth + 1);
  }
}

// --- PHP ---

// WordPress registers its hooks, blocks and routes by call, so those calls are the file's map too.
const PHP_CALLS = /^(add_action|add_filter|add_shortcode|register_\w+)$/;
const PHP_TYPES = new Set(["class_declaration", "interface_declaration", "trait_declaration", "enum_declaration"]);

function phpStatements(w: Walk, nodes: Node[], depth: number) {
  for (const node of nodes) {
    switch (node.type) {
      case "namespace_use_declaration":
        for (const c of node.namedChildren) w.imports.push(c.text);
        break;
      case "namespace_definition": {
        const body = node.childForFieldName("body");
        w.add(node, depth, { body });
        if (body) phpStatements(w, body.namedChildren, depth + 1);
        break;
      }
      case "function_definition":
        w.add(node, depth, { body: node.childForFieldName("body") });
        break;
      case "const_declaration":
        w.add(node, depth, { name: node.namedChildren[0]?.namedChildren[0]?.text });
        break;
      // `if (!function_exists('x')) { function x() … }`, as themes and plugins guard them.
      case "if_statement": {
        const body = node.childForFieldName("body");
        if (body) phpStatements(w, body.type === "compound_statement" ? body.namedChildren : [body], depth);
        break;
      }
      case "expression_statement": {
        const call = node.namedChildren[0];
        const fn = call?.type === "function_call_expression" ? call.childForFieldName("function")?.text ?? "" : "";
        if (call && PHP_CALLS.test(fn)) w.add(call, depth, { name: call.childForFieldName("arguments")?.namedChildren[0]?.text.replace(/^["']|["']$/g, "") ?? fn });
        break;
      }
      default:
        if (PHP_TYPES.has(node.type)) {
          const body = node.childForFieldName("body");
          w.add(node, depth, { body });
          for (const m of body?.namedChildren ?? []) if (m.type === "method_declaration") w.add(m, depth + 1, { body: m.childForFieldName("body") });
        }
    }
  }
}

// --- CSS ---

const CSS_GROUPS = new Set(["media_statement", "supports_statement", "at_rule"]);

function cssRules(w: Walk, nodes: Node[], depth: number) {
  for (const node of nodes) {
    if (node.type === "import_statement") {
      const s = node.namedChildren[0];
      if (s) w.imports.push(unquote(s.text));
    } else if (node.type === "rule_set") {
      const sel = node.namedChildren.find((c) => c.type === "selectors");
      if (sel) w.add(sel, depth, { name: sel.text });
    } else if (node.type === "keyframes_statement") {
      w.add(node, depth, { body: node.namedChildren.find((c) => c.type === "keyframe_block_list"), name: node.namedChildren.find((c) => c.type === "keyframes_name")?.text });
    } else if (CSS_GROUPS.has(node.type)) {
      const block = node.namedChildren.find((c) => c.type === "block");
      w.add(node, depth, { body: block });
      if (block && depth === 0) cssRules(w, block.namedChildren, depth + 1);
    }
  }
}

// --- JSON ---

/** The top level's keys, each with its value in brief: an object's own keys, an array's length. */
function jsonKeys(w: Walk, root: Node) {
  const code = (n: Node | undefined) => n?.namedChildren.find((c) => c.type !== "comment");
  const top = code(code(code(root)));
  if (top?.type !== "object") return;
  for (const pair of top.namedChildren) {
    if (pair.type !== "pair") continue;
    const key = unquote(pair.childForFieldName("key")?.text ?? "");
    const value = pair.childForFieldName("value");
    let brief = value ? clip(value.text, 60) : "";
    if (value?.type === "object") {
      const keys = value.namedChildren.filter((p) => p.type === "pair").map((p) => unquote(p.childForFieldName("key")?.text ?? ""));
      brief = `{ ${keys.slice(0, 10).join(", ")}${keys.length > 10 ? `, … ${keys.length - 10} more` : ""} }`;
    } else if (value?.type === "array") brief = `[${value.namedChildren.filter((c) => c.type !== "comment").length} items]`;
    w.symbols.push({ line: pair.startPosition.row + 1, depth: 0, name: key, text: clip(`${key}: ${brief}`, 200) });
  }
}

/** Parses one file and reads its outline. The tree is freed before it returns. */
export function outlineSource(parser: Parser, language: Language, lang: Lang, text: string): FileOutline {
  // JSON as a JavaScript expression: one character before the first line, so lines stay put.
  const src = lang === "json" ? `(${text}\n)` : text;
  parser.setLanguage(language);
  const tree = parser.parse(src);
  const w = new Walk(src);
  if (!tree) return w;
  try {
    const top = tree.rootNode.namedChildren;
    if (lang === "json") jsonKeys(w, tree.rootNode);
    else if (lang === "css") cssRules(w, top, 0);
    else if (lang === "php") phpStatements(w, top, 0);
    else if (lang === "python") pyStatements(w, top, 0);
    else jsStatements(w, top, 0);
  } finally {
    tree.delete();
  }
  return { imports: w.imports, symbols: w.symbols };
}

/** Only the symbols whose name has `query` in it, each with the class or block it's in. */
export function matching(o: FileOutline, query: string): Sym[] {
  const want = query.toLowerCase();
  const out: Sym[] = [];
  const parents: Sym[] = [];
  for (const s of o.symbols) {
    parents.length = s.depth;
    if (s.name.toLowerCase().includes(want)) {
      for (const p of parents) if (p && !out.includes(p)) out.push(p);
      out.push(s);
    }
    parents[s.depth] = s;
  }
  return out;
}

/** Outline lines: `12: export function Page()`, members indented under their class. */
export const symbolLines = (symbols: Sym[], indent = "") => symbols.map((s) => `${indent}${"  ".repeat(s.depth)}${s.line}: ${s.text}`);
