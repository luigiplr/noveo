// The design panel's engine: the picked element, where it is written in the source, and the changes
// made to it. A change shows on the page at once (its classes, text or src), then goes into the
// source a moment later through quickEdit.ts, so the hot reload brings back what is already on
// screen. Undo and redo put back both the file and the page. A burst of edits becomes one version.
import { useSyncExternalStore } from "react";
import defaultThemeCss from "tailwindcss/theme.css?raw";
import { APP_DIR, guestExec, readFile, writeFile } from "@/linux";
import { fileChanged, getState, onFactory, saveVersion } from "@/ui/factory";
import { findByDom, inspectAt, locateAt, planTextEdit, setAttr, setClasses, setText, type DomProbe, type EditError, type EditResult, type ElementInfo } from "@/ui/quickEdit";
import { askAgent } from "@/ui/selection";
import { classTools, paletteRows, themeColors, themeNames, type ClassTools, type ColorToken, type Prop, type Sides } from "./tailwind";
import { showClasses } from "./liveCss";
import { burstLabel, nounOf } from "./labels";

/** Where React says an element was written: its own JSX (host), or a component that renders it as its root. */
export type SourceHit = { file: string; line?: number; col?: number; name: string; host: boolean };

/** What the picker knows about the element it picked. */
export type Selection = {
  el: HTMLElement;
  component?: string;
  /** Host first, then the components that render it at their root, inner first (source maps take a moment). */
  sources: Promise<SourceHit[]>;
  /** App files behind it and the components around it, for a text edit's fallback. */
  files: Promise<string[]>;
  /** "Hero · h1" for any element on the page, as the picker labels them. */
  labelOf: (el: Element) => string;
  /** Picks another element (a crumb, a child). */
  pick: (el: Element) => void;
};

type Spot = { file: string; start: number; info: ElementInfo };
type DomState = { cls: string | null; text: string | null; attrs: Record<string, string | null> };

type Target = Omit<Selection, "sources" | "files"> & {
  sources: SourceHit[];
  files: string[];
  status: "finding" | "ready" | "none";
  spot: Spot | null;
  textSpot: Spot | null;
  /** The element is the root of this component, edited where the component is written. */
  shared?: string;
  wanted: { entry: Entry; text: string }[];
  /** The element's text as the source has it: what a text edit looks for. */
  sourceText: string | null;
  /** Its classes when it was picked. A change can be on the page before the source is found, which still has these. */
  sourceClasses: string;
  /** Settles once the source has been looked for: writes wait for it. */
  located: Promise<void>;
};

type Entry = {
  key: string;
  target: Target;
  el: HTMLElement;
  before: DomState;
  after: DomState;
  files: Map<string, { before: string; after: string }>;
  at: number;
};

type Op = { entry: Entry; kind: "class" | "text" | "attr"; describe: string; run: (code: string, spot: Spot) => EditResult; /** a text edit's new text */ to?: string };

const IMG_ATTRS = ["src", "alt", "srcset"];
const TEXT_FILE = /\.(jsx|tsx|js|ts|mjs)$/;

let target: Target | null = null;
let projectCss = "";
let tools: ClassTools = classTools("");
/** The project's own font sizes, radii and shadows (`text-display`), for the panel's lists. */
let names = { text: [] as string[], radius: [] as string[], shadow: [] as string[] };
let colors: { project: ColorToken[]; palette: ReturnType<typeof paletteRows> } = { project: [], palette: { hues: [], plain: [] } };
const done: Entry[] = [];
const undone: Entry[] = [];
const pending: Op[] = [];
let flushTimer: number | undefined;
let flushing: Promise<void> | null = null;
/** Changes waiting for the agent's turn to end before they are written. */
let held = false;
let saving = false;
let lastError: EditError | null = null;

// --- the store the panel reads -------------------------------------------------------------

let rev = 0;
const listeners = new Set<() => void>();
const publish = () => { rev++; for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export function useDesign() {
  useSyncExternalStore(subscribe, () => rev);
  return target ? view(target) : null;
}

const COMPUTED = ["fontSize", "fontWeight", "color", "backgroundColor", "borderTopColor", "borderTopWidth", "borderRadius", "boxShadow", "opacity", "display", "flexDirection", "alignItems", "justifyContent", "gap", "width", "height", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "marginTop", "marginRight", "marginBottom", "marginLeft", "textAlign"] as const;

function view(t: Target) {
  const el = t.el;
  const cs = el.ownerDocument.defaultView?.getComputedStyle(el);
  const computed = Object.fromEntries(COMPUTED.map((k) => [k, cs?.[k] ?? ""])) as Record<(typeof COMPUTED)[number], string>;
  const tag = el.tagName.toLowerCase();
  const crumbs: { label: string; el: Element }[] = [];
  for (let p = el.parentElement; p && p.tagName !== "BODY" && p.tagName !== "HTML" && crumbs.length < 6; p = p.parentElement) crumbs.unshift({ label: t.labelOf(p), el: p });
  const kids = [...el.children].filter((c) => !["SCRIPT", "STYLE", "TEMPLATE"].includes(c.tagName)).slice(0, 12).map((c) => ({ label: t.labelOf(c), el: c }));
  const classLock: EditError | null = t.status === "none" ? "not-found" : t.spot?.info.classes.kind === "dynamic" ? "dynamic-class" : null;
  const textNode = ownText(el);
  // Its drawn size: the computed width and height read "auto" for inline and some flex items.
  const box = el.getBoundingClientRect();
  return {
    el,
    tag,
    label: t.labelOf(el),
    status: t.status,
    classes: el.getAttribute("class") ?? "",
    text: textNode ? textNode.data : null,
    image: tag === "img" ? { src: t.spot?.info.attrs.src ?? el.getAttribute("src") ?? "", alt: el.getAttribute("alt") ?? "" } : null,
    imageLock: t.status === "none" ? "not-found" as const : t.spot && t.spot.info.attrs.src === null ? "dynamic-attr" as const : null,
    computed,
    size: { w: Math.round(box.width), h: Math.round(box.height) },
    classLock,
    shared: t.shared,
    repeated: !!t.spot?.info.repeated,
    file: t.spot?.file,
    wanted: t.wanted.map((w) => w.text),
    lastError,
    crumbs,
    kids,
    canUndo: done.length > 0,
    canRedo: undone.length > 0,
    saving: saving || pending.length > 0,
    held,
    tools,
    colors,
    names,
    pick: t.pick,
  };
}
export type DesignView = ReturnType<typeof view>;

// --- choosing an element ---------------------------------------------------------------------

/** The element picked in the preview becomes the panel's. */
export function select(sel: Selection) {
  if (target?.el === sel.el) return;
  endBurst();
  const t: Target = { ...sel, sources: [], files: [], status: "finding", spot: null, textSpot: null, wanted: [], sourceText: ownText(sel.el)?.data ?? null, sourceClasses: sel.el.getAttribute("class") ?? "", located: Promise.resolve() };
  target = t;
  lastError = null;
  publish();
  void loadTheme().then(publish);
  t.located = Promise.all([sel.sources.catch(() => []), sel.files.catch(() => [])])
    .then(([sources, files]) => { t.sources = sources; t.files = files; return locate(t); })
    .catch((e) => { console.warn("[design] could not find the element's source", e); t.status = "none"; })
    .then(() => { if (target === t) publish(); });
}

/** Nothing picked: the panel closes, and the burst of edits so far becomes a version. */
export function clear() {
  if (!target) return;
  void flushNow().then(endBurst);
  target = null;
  publish();
}

/** The same element, found again after the page reloaded. */
export function rebind(el: HTMLElement) {
  if (!target || target.el === el) return;
  target.el = el;
  publish();
}

export const selectedElement = () => target?.el ?? null;

/** Something on the page moved or changed: the panel's readings follow. */
export const refresh = () => { if (target) publish(); };

async function loadTheme() {
  let css = "";
  for (const f of ["app/globals.css", "src/app/globals.css", "styles/globals.css", "app/global.css"]) {
    css = (await readFile(f).catch(() => null)) ?? "";
    if (css) break;
  }
  if (css === projectCss && colors.palette.hues.length) return;
  projectCss = css;
  tools = classTools(css);
  names = { text: themeNames(css, "text"), radius: themeNames(css, "radius"), shadow: themeNames(css, "shadow") };
  const own = themeColors(css);
  const doc = target?.el.ownerDocument;
  colors = {
    project: own.tokens.map((t) => ({ name: t.name, value: resolveColor(t.value, t.name, doc) })),
    palette: own.clearsDefaults ? { hues: [], plain: [] } : paletteRows(themeColors(defaultThemeCss).tokens),
  };
}

/** A token like `var(--primary)` as the colour the page gives it, so its swatch shows true. */
function resolveColor(value: string, name: string, doc?: Document): string {
  if (!value.includes("var(") || !doc?.defaultView) return value;
  const root = doc.defaultView.getComputedStyle(doc.documentElement);
  const own = root.getPropertyValue(`--color-${name}`).trim();
  if (own && !own.includes("var(")) return own;
  return value.replace(/var\((--[\w-]+)[^)]*\)/g, (m, v: string) => root.getPropertyValue(v).trim() || m);
}

/** The element's only child, when that is a text node with something in it. */
function ownText(el: Element): Text | null {
  const only = el.childNodes.length === 1 ? el.firstChild : null;
  return only?.nodeType === Node.TEXT_NODE && (only as Text).data.trim() ? (only as Text) : null;
}

const hasText = (s: Spot | null) => !!s && (s.info.text.kind === "text" || s.info.text.kind === "literal");
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** What the source should say of an element: its tag, classes and own text. */
type Written = { tag: string; classes: string; text: string | null };

/**
 * Whether the JSX found agrees with the element as it was written: its static classes are all on it and
 * its written text is its text. A stack frame that points at the wrong line can't edit the wrong element.
 */
function fits(s: Spot | null, el: Written, host: boolean): Spot | null {
  if (!s) return null;
  if (host && s.info.name !== el.tag) return null;
  const classes = new Set(el.classes.split(/\s+/));
  const c = s.info.classes;
  if ((c.kind === "literal" || c.kind === "call") && c.value.split(/\s+/).some((x) => x && !classes.has(x))) return null;
  if (el.text !== null && (s.info.text.kind === "text" || s.info.text.kind === "literal") && squash(s.info.text.value) !== squash(el.text)) return null;
  return s;
}

/** Finds where the element is written: its own JSX, the component it is the root of, or by its classes and text. */
async function locate(t: Target) {
  const tag = t.el.tagName.toLowerCase();
  const written: Written = { tag, classes: t.sourceClasses, text: t.sourceText };
  const codes = new Map<string, string | null>();
  const read = async (f: string) => {
    if (!codes.has(f)) codes.set(f, await readFile(f).catch(() => null));
    return codes.get(f) ?? null;
  };
  const spotAt = async (s: SourceHit, name: string): Promise<Spot | null> => {
    const code = s.line ? await read(s.file) : null;
    if (!code) return null;
    const start = locateAt(code, s.line!, s.col, [name]) ?? locateAt(code, s.line!, s.col, []);
    const info = start === null ? null : inspectAt(code, start);
    return info && start !== null ? { file: s.file, start, info } : null;
  };
  const host = t.sources.find((s) => s.host);
  const own = fits(host ? await spotAt(host, tag) : null, written, true);
  // The innermost component this element is the root of, where that component is used.
  let found: Spot | null = null, useName: string | undefined;
  for (const s of t.sources.filter((x) => !x.host)) {
    found = await spotAt(s, s.name);
    if (found) { useName = s.name; break; }
  }
  const use = fits(found, written, false);
  if (own) {
    t.spot = own;
    // A component that passes its className on is styled where it is used; one that doesn't, where it is written.
    if (use && own.info.classes.forwards) t.spot = use;
    else if (found) t.shared = useName;
    t.textSpot = hasText(own) ? own : hasText(use) ? use : null;
  } else if (use) {
    t.spot = use;
    t.textSpot = hasText(use) ? use : null;
  } else {
    const m = await matchDom(t, read);
    t.spot = m;
    t.textSpot = hasText(m) ? m : null;
  }
  t.status = t.spot ? "ready" : "none";
}

/** No source location (a server component's element): the one JSX element that matches it, from grep's candidates. */
async function matchDom(t: Target, read: (f: string) => Promise<string | null>): Promise<Spot | null> {
  const el = t.el;
  const text = t.sourceText === null ? undefined : squash(t.sourceText);
  const classes = t.sourceClasses;
  const longest = classes.split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length)[0];
  const needles = [text && text.length > 2 ? text.slice(0, 60) : null, longest, t.component ? `function ${t.component}` : null].filter((x): x is string => !!x);
  const files = new Set(t.files.concat(t.sources.map((s) => s.file)));
  if (needles.length) {
    // Alpine's grep is BusyBox's, which has no --include: TEXT_FILE below keeps the source files.
    const args = ["-rlsF", ...needles.flatMap((n) => ["-e", n]), "app", "components", "src", "lib"];
    const r = await guestExec("grep", args, { cwd: APP_DIR, timeoutMs: 10_000 }).catch(() => null);
    for (const f of new TextDecoder().decode(r?.stdout ?? new Uint8Array()).split("\n")) if (f && !f.includes("node_modules")) files.add(f.replace(/^\.\//, ""));
  }
  const read2 = await Promise.all([...files].filter((f) => TEXT_FILE.test(f)).slice(0, 20).map(async (path) => ({ path, text: await read(path) })));
  const attrs: Record<string, string> = {};
  for (const a of ["alt", "href", "type", "name", "placeholder", "role", "aria-label"]) { const v = el.getAttribute(a); if (v !== null) attrs[a] = v; }
  const src = el.getAttribute("src");
  if (src && !src.startsWith("/_next/")) attrs.src = src;
  const probe: DomProbe = { tag: el.tagName.toLowerCase(), classes, text, id: el.id || undefined, attrs, component: t.component };
  const hit = findByDom(read2.filter((f): f is { path: string; text: string } => f.text !== null), probe);
  if (!hit) return null;
  const code = await read(hit.path);
  const info = code ? inspectAt(code, hit.start) : null;
  return info ? { file: hit.path, start: hit.start, info } : null;
}

// --- making changes --------------------------------------------------------------------------

function domState(el: HTMLElement): DomState {
  const attrs: Record<string, string | null> = {};
  if (el.tagName === "IMG") for (const a of IMG_ATTRS) attrs[a] = el.getAttribute(a);
  return { cls: el.getAttribute("class"), text: ownText(el)?.data ?? null, attrs };
}

function applyDom(el: HTMLElement, s: DomState) {
  if (s.cls === null) el.removeAttribute("class");
  else if (el.getAttribute("class") !== s.cls) el.setAttribute("class", s.cls);
  const node = ownText(el);
  if (node && s.text !== null && node.data !== s.text) node.data = s.text;
  for (const [k, v] of Object.entries(s.attrs)) {
    if (v === null) el.removeAttribute(k);
    else if (el.getAttribute(k) !== v) el.setAttribute(k, v);
  }
  if (s.cls) void showClasses(el.ownerDocument, s.cls.split(/\s+/).filter(Boolean), projectCss);
}

/** One change: shown now, written soon. Changes to the same control in a row are one step of undo. */
function change(key: string, kind: Op["kind"], dom: (s: DomState) => DomState, run: Op["run"], describe: (before: DomState, after: DomState) => string, extra: Partial<Op> = {}) {
  const t = target;
  if (!t) return;
  const el = t.el;
  const before = domState(el);
  const after = dom(before);
  if (JSON.stringify(after) === JSON.stringify(before)) return;
  applyDom(el, after);
  const top = done.at(-1);
  let entry: Entry;
  if (top && top.key === key && top.target === t && top.el === el && Date.now() - top.at < 1500 && !undone.length) {
    entry = top;
    entry.after = after;
    entry.at = Date.now();
  } else {
    entry = { key, target: t, el, before, after, files: new Map(), at: Date.now() };
    done.push(entry);
  }
  undone.length = 0;
  pending.push({ entry, kind, run, describe: describe(entry.before, after), ...extra });
  lastError = null;
  publish();
  clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => void flush(), kind === "text" ? 500 : 250);
}

const classDiff = (a: string | null, b: string | null) => {
  const x = new Set((a ?? "").split(/\s+/).filter(Boolean)), y = new Set((b ?? "").split(/\s+/).filter(Boolean));
  const add = [...y].filter((c) => !x.has(c)), drop = [...x].filter((c) => !y.has(c));
  return add.length ? `use ${add.join(" ")}${drop.length ? ` instead of ${drop.join(" ")}` : ""}` : `remove ${drop.join(" ")}`;
};

function classChange(key: string, next: (classes: string) => string) {
  change(key, "class", (s) => ({ ...s, cls: next(s.cls ?? "") || null }), (code, spot) => setClasses(code, spot.start, next), (a, b) => classDiff(a.cls, b.cls));
}

/** Sets a control (font size, colour, radius…) to a value, or with null takes its class away. */
export function setProp(prop: Prop, value: string | null) {
  classChange(prop, (c) => tools.apply(c, prop, value));
}

/** Sets padding or margin on one side, or on all four. */
export function setSpacing(kind: "p" | "m", side: keyof Sides | "all", value: string | null) {
  classChange(`${kind}.${side}`, (c) => tools.setSide(c, kind, side, value));
}

/** Changes the element's text. */
export function setElementText(text: string) {
  const t = target;
  const node = t && ownText(t.el);
  if (!t || !node || !text.trim()) return;
  change("text", "text", (s) => ({ ...s, text }), (code, spot) => setText(code, spot.start, t.sourceText ?? "", text), (_, b) => `change its text to "${(b.text ?? "").trim()}"`, { to: text });
}

/** Changes an image's src or alt. A new src drops the srcset next/image wrote, so the new picture shows. */
export function setImage(name: "src" | "alt", value: string) {
  change(`img.${name}`, "attr", (s) => ({ ...s, attrs: { ...s.attrs, [name]: value, ...(name === "src" ? { srcset: null } : {}) } }), (code, spot) => setAttr(code, spot.start, name, value), () => `set its ${name} to "${value}"`);
}

/** Writes what is waiting now (before an undo, or when the panel closes). */
async function flushNow() {
  clearTimeout(flushTimer);
  await flush();
}

function flush(): Promise<void> {
  if (flushing) return flushing.then(() => flush());
  if (!pending.length) return Promise.resolve();
  if (getState().busy) { held = true; publish(); return Promise.resolve(); }
  held = false;
  saving = true;
  flushing = writeOps(pending.splice(0)).finally(() => { flushing = null; saving = false; publish(); });
  return flushing;
}

/** Finds the spot again when the file changed under it (the agent, or another editor). */
function freshSpot(spot: Spot, code: string, el: HTMLElement, text: string | null): Spot | null {
  const info = inspectAt(code, spot.start);
  // Unchanged since the last write here: the same name, classes and text where they were.
  if (info && info.name === spot.info.name && JSON.stringify([info.classes, info.text]) === JSON.stringify([spot.info.classes, spot.info.text])) return { ...spot, info };
  const written: Written = { tag: el.tagName.toLowerCase(), classes: el.getAttribute("class") ?? "", text };
  const start = locateAt(code, spot.info.line, undefined, [spot.info.name]);
  const again = start === null ? null : inspectAt(code, start);
  const near = again && start !== null ? fits({ file: spot.file, start, info: again }, written, false) : null;
  if (near) return near;
  const hit = findByDom([{ path: spot.file, text: code }], { ...written, text: text ?? undefined });
  const byDom = hit ? inspectAt(code, hit.start) : null;
  return hit && byDom ? { file: spot.file, start: hit.start, info: byDom } : null;
}

async function writeOps(ops: Op[]) {
  const codes = new Map<string, string>();
  const originals = new Map<string, string>();
  const read = async (f: string) => {
    if (!codes.has(f)) { const c = await readFile(f).catch(() => null); if (c !== null) { codes.set(f, c); originals.set(f, c); } }
    return codes.get(f) ?? null;
  };
  const record = (op: Op, file: string, before: string, after: string) => {
    const f = op.entry.files.get(file);
    if (f) f.after = after;
    else op.entry.files.set(file, { before, after });
    codes.set(file, after);
    shiftSpots(file, before, after);
  };
  // Typing gives a text edit per key: only the last of each step needs writing.
  ops = ops.filter((op, i) => op.kind !== "text" || !ops.slice(i + 1).some((o) => o.kind === "text" && o.entry === op.entry));
  for (const op of ops) {
    const t = op.entry.target;
    await t.located;
    const wroteText = () => { if (op.kind === "text" && op.to) t.sourceText = op.to; };
    const slot = op.kind === "text" ? "textSpot" : "spot";
    let spot = t[slot];
    let error: EditError | null = null;
    if (spot) {
      const code = await read(spot.file);
      const fresh = code === null ? null : freshSpot(spot, code, op.entry.el, t.sourceText);
      if (fresh && code !== null) {
        t[slot] = spot = fresh;
        const r = op.run(code, fresh);
        if ("error" in r) error = r.error;
        else { record(op, spot.file, code, r.code); wroteText(); continue; }
      } else error = "not-found";
    } else error = op.kind === "text" ? "dynamic-text" : t.status === "none" ? "not-found" : op.kind === "class" ? "dynamic-class" : "dynamic-attr";
    // Text the element's JSX doesn't write out may still be written once somewhere near it.
    if (op.kind === "text" && op.to && t.sourceText) {
      const files = [...new Set([t.spot?.file, ...t.files].filter((f): f is string => !!f))];
      const texts = (await Promise.all(files.map(async (path) => ({ path, text: await read(path) })))).filter((f): f is { path: string; text: string } => f.text !== null);
      const plan = planTextEdit(texts, t.sourceText, op.to);
      if (plan) { record(op, plan.path, codes.get(plan.path)!, plan.text); wroteText(); continue; }
    }
    lastError = error;
    const w = t.wanted.find((x) => x.entry === op.entry);
    if (w) w.text = op.describe;
    else t.wanted.push({ entry: op.entry, text: op.describe });
  }
  let wrote = false;
  for (const [file, code] of codes) {
    if (code === originals.get(file)) continue;
    try {
      await writeFile(file, code);
      wrote = true;
    } catch (e) {
      console.warn("[design] could not write", file, e);
    }
  }
  if (wrote) {
    fileChanged();
    for (const op of ops) if (op.entry.files.size) noteBurst(op.entry.target);
  }
}

/** A write before an element's JSX moves it along by the same amount. */
function shiftSpots(file: string, before: string, after: string) {
  let at = 0;
  const n = Math.min(before.length, after.length);
  while (at < n && before.charCodeAt(at) === after.charCodeAt(at)) at++;
  const delta = after.length - before.length;
  const targets = new Set([target, ...done.map((e) => e.target), ...undone.map((e) => e.target)]);
  for (const t of targets) {
    if (!t) continue;
    for (const slot of ["spot", "textSpot"] as const) {
      const s = t[slot];
      if (!s || s.file !== file) continue;
      // Moved along by a write before it, and read again: freshSpot compares against what is written now.
      const start = s.start > at ? s.start + delta : s.start;
      t[slot] = { ...s, start, info: inspectAt(after, start) ?? s.info };
    }
    if (t.spot && t.textSpot && t.spot.file === t.textSpot.file && t.spot.start === t.textSpot.start) t.textSpot = t.spot;
  }
}

/** Undo: the step's files back as they were (unless something else changed them since), and the page with them. */
export async function undo() {
  await flushNow();
  const e = done.pop();
  if (!e) return;
  if (!(await swap(e, "after", "before"))) { done.push(e); publish(); return; }
  undone.push(e);
  e.target.wanted = e.target.wanted.filter((w) => w.entry !== e);
  publish();
}

export async function redo() {
  await flushNow();
  const e = undone.pop();
  if (!e) return;
  if (!(await swap(e, "before", "after"))) { undone.push(e); publish(); return; }
  done.push(e);
  publish();
}

async function swap(e: Entry, from: "before" | "after", to: "before" | "after"): Promise<boolean> {
  for (const [file, v] of e.files) {
    if ((await readFile(file).catch(() => null)) !== v[from]) {
      const { toast } = await import("sonner");
      toast(`${file} changed since, so this can't be undone`);
      return false;
    }
  }
  for (const [file, v] of e.files) {
    await writeFile(file, v[to]);
    shiftSpots(file, v[from], v[to]);
  }
  if (e.files.size) { fileChanged(); noteBurst(e.target); }
  if (e.key === "text" && e.files.size) e.target.sourceText = e[to].text;
  if (e.el.isConnected) applyDom(e.el, e[to]);
  else if (e.target === target) applyDom(target.el, e[to]);
  e.at = 0; // a change after an undo starts a new step
  return true;
}

// Changes the agent should make: the ones that couldn't be written here, or a blank ask.
export function askTheAgent() {
  const t = target;
  if (!t) return;
  const wanted = t.wanted.map((w) => w.text);
  askAgent(wanted.length ? `Make these changes to the selected element: ${wanted.join("; ")}.` : "");
  t.wanted = []; // they are the composer's now
  lastError = null;
  publish();
}

// --- versions ------------------------------------------------------------------------------------

let burst: { nouns: string[]; timer: number } | null = null;

function noteBurst(t: Target) {
  const noun = nounOf(t.el.tagName.toLowerCase(), t.shared ?? t.component);
  burst ??= { nouns: [], timer: 0 };
  if (!burst.nouns.includes(noun)) burst.nouns.push(noun);
  clearTimeout(burst.timer);
  burst.timer = window.setTimeout(endBurst, 5000);
}

function endBurst() {
  const b = burst;
  if (!b) return;
  burst = null;
  clearTimeout(b.timer);
  // Mid-turn the agent's own version takes these edits in.
  if (!b.nouns.length || getState().busy) return;
  void saveVersion(burstLabel(b.nouns)).catch((e) => console.warn("[design] could not save a version", e));
}

// Changes held during the agent's turn are written once it ends.
onFactory(() => { if (held && !getState().busy) void flush(); });
