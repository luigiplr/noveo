// Visual edit's element picker: hover the preview to outline an element, click to pick it, and
// double-click a bit of text to change it in place (quickEdit.ts says when that is safe).
// Loaded only when the picker is first turned on. The element's source location comes from
// bippy (MIT, by Aiden Bai): it reads React's fiber for a DOM node, and maps React 19's JSX
// stacks (_debugStack) through the bundle's source maps to the app's file:line. That works for
// both builds without changing the project: next dev serves its own maps, and the in-tab build
// (src/instant.ts) writes one from the first pick on. Server components' elements carry
// server-side stacks the browser can't map; for those the pick names the component and gives
// the DOM context instead.
import { getDisplayName, getFiberFromHostInstance, isCompositeFiber, type Fiber } from "bippy";
import { getSource } from "bippy/source";
import { wantSourceMaps } from "@/instant";
import { readFile, writeFile } from "@/linux";
import { fileChanged, getState, previewFrame, reload, send } from "./factory";
import { planTextEdit } from "./quickEdit";
import { frameScale } from "./previewDevice";
import { appPath, currentPick, onPickChange, PICK_IMAGE, setPick, setPicking, type Picked } from "./selection";

/** Next.js's and React's own wrappers: not what a person means by "this component". */
const INTERNAL = /^(Inner|Outer)LayoutRouter$|^RenderFromTemplateContext$|ScrollAndFocusHandler$|Boundary(Handler)?$|^HTTPAccessFallback|^(App)?Router$|^HotReload$|^ServerRoot$|^Root$|^AppDevOverlay|^ReactDevOverlay|^Head(Manager)?$|^Segment|Provider$|^Suspense$|^Fragment$|^StrictMode$|^ClientPageRoot$|^ClientSegmentRoot$|^MetadataBoundary|^ViewportBoundary|^OutletBoundary|^__next|^PathnameContextProviderAdapter$|^Inner$|^App$/;

let stopCurrent: (() => void) | null = null;
let selected: { el: Element; box: HTMLDivElement; off: () => void } | null = null;

/** Turns select mode on: clicks in the preview pick elements until Escape or the toggle turns it off. */
export function startPicking() {
  if (stopCurrent) return;
  const f = previewFrame();
  if (!f) return;
  const { pane, iframe } = f;
  // The in-tab build has no source map until something reads one: rebuild it with one.
  if (wantSourceMaps() && getState().lane === "instant") reload();
  setPicking(true);
  const hover = box(pane, "hover");
  let doc: Document | null = null;
  let style: HTMLStyleElement | null = null;
  /** The text being edited in place (a double click), which takes the keys and presses meanwhile. */
  let edit: TextEdit | null = null;
  const inEdit = (e: Event) => !!edit && edit.el.contains(e.target as Node | null);

  const move = (e: Event) => {
    const el = elementOf(e.target);
    if (edit || !el || el === doc?.documentElement || el === doc?.body) { hover.hidden = true; return; }
    place(hover, el, label(el));
  };
  // Every press in the page is the picker's, so the app's own handlers never run on it.
  const swallow = (e: Event) => { if (inEdit(e)) return; e.preventDefault(); e.stopPropagation(); };
  const click = (e: Event) => {
    if (inEdit(e)) return;
    swallow(e);
    edit?.cancel();
    const el = elementOf(e.target);
    if (el) void pick(el, pane);
  };
  const dblclick = (e: Event) => {
    if (inEdit(e)) return;
    swallow(e);
    const el = elementOf(e.target) as HTMLElement | null;
    if (!el || edit || !textNodeOf(el)) return;
    hover.hidden = true;
    edit = editText(el, pane, () => { edit = null; });
  };
  const key = (e: KeyboardEvent) => {
    if (edit) { edit.key(e); return; }
    if (e.key === "Escape") { swallow(e); stop(); }
  };
  const bind = () => {
    unbind();
    try { doc = iframe.contentDocument; } catch { doc = null; }
    if (!doc) return;
    style = doc.createElement("style");
    style.textContent = "*,*::before,*::after{cursor:crosshair!important}[data-noveo-editing],[data-noveo-editing] *{cursor:text!important}";
    doc.head?.append(style);
    doc.addEventListener("pointermove", move, true);
    for (const t of SWALLOWED) doc.addEventListener(t, swallow, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("dblclick", dblclick, true);
    doc.addEventListener("keydown", key, true);
  };
  const unbind = () => {
    edit?.cancel();
    if (!doc) return;
    style?.remove();
    doc.removeEventListener("pointermove", move, true);
    for (const t of SWALLOWED) doc.removeEventListener(t, swallow, true);
    doc.removeEventListener("click", click, true);
    doc.removeEventListener("dblclick", dblclick, true);
    doc.removeEventListener("keydown", key, true);
    doc = null;
  };
  const stop = () => {
    unbind();
    iframe.removeEventListener("load", bind);
    pane.ownerDocument.removeEventListener("keydown", key, true);
    hover.remove();
    stopCurrent = null;
    setPicking(false);
  };
  bind();
  iframe.addEventListener("load", bind); // a navigation or a rebuild replaces the document
  pane.ownerDocument.addEventListener("keydown", key, true);
  stopCurrent = stop;
}

/** The event's element. The page is another realm, so `instanceof Element` would say no. */
const elementOf = (t: EventTarget | null) => ((t as Node | null)?.nodeType === Node.ELEMENT_NODE ? (t as Element) : null);

const SWALLOWED = ["pointerdown", "mousedown", "pointerup", "mouseup", "submit"];

type TextEdit = { el: HTMLElement; key: (e: KeyboardEvent) => void; cancel: () => void };

/** An element whose only child is one text node with something in it: text that can be edited in place. */
function textNodeOf(el: Element): Text | null {
  const only = el.childNodes.length === 1 ? el.firstChild : null;
  return only?.nodeType === Node.TEXT_NODE && (only as Text).data.trim() ? (only as Text) : null;
}

/**
 * Makes the element's text editable where it is. Enter saves it to the source (quickEdit), Escape
 * or leaving it puts the old text back. The element's own text node is kept, so React's hold on it
 * stays good; the attribute comes off again either way.
 */
function editText(el: HTMLElement, pane: HTMLElement, done: () => void): TextEdit {
  const node = textNodeOf(el)!;
  const old = node.data;
  const hadEditable = el.getAttribute("contenteditable");
  el.setAttribute("contenteditable", "plaintext-only");
  if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
  el.dataset.noveoEditing = "";
  el.focus();
  el.ownerDocument.getSelection()?.selectAllChildren(el);
  let over = false;
  const finish = (text: string | null) => {
    if (over) return;
    over = true;
    el.removeEventListener("blur", onBlur);
    if (hadEditable === null) el.removeAttribute("contenteditable");
    else el.setAttribute("contenteditable", hadEditable);
    delete el.dataset.noveoEditing;
    el.replaceChildren(node);
    node.data = old;
    done();
    if (text !== null && text.trim() !== old.trim()) void saveText(el, node, old, text, pane);
  };
  const onBlur = () => finish(null);
  el.addEventListener("blur", onBlur);
  return {
    el,
    key(e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); finish(el.textContent ?? ""); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null); }
    },
    cancel: () => finish(null),
  };
}

/** Writes the new text into the source when it is there exactly once; otherwise the agent is asked. */
async function saveText(el: HTMLElement, node: Text, old: string, text: string, pane: HTMLElement) {
  const { toast } = await import("sonner");
  if (getState().busy) { toast("Try again once this turn is done"); return; }
  const files = await sourceFilesOf(fiberOf(el), el.ownerDocument.defaultView ?? window);
  const read = await Promise.all(files.map(async (path) => ({ path, text: await readFile(path) })));
  const plan = planTextEdit(read.filter((f): f is { path: string; text: string } => f.text !== null), old, text);
  if (plan) {
    try {
      await writeFile(plan.path, plan.text);
      node.data = text.replace(/\s+/g, " ").trim(); // shown at once; the rebuild brings the same
      fileChanged();
      toast(`Saved to ${plan.path}`);
      return;
    } catch (e) {
      console.warn("[inspect] quick edit", e);
    }
  }
  // Not a safe literal swap: the agent makes the change, with the element picked.
  await pick(el, pane);
  const why = await send(`Change the text "${old.trim()}" to "${text.trim()}".`);
  if (why) toast.error(why);
}

export function stopPicking() { stopCurrent?.(); }

/** An outline over the preview, in the pane (place() adds where the frame sits in it). */
function box(pane: HTMLElement, kind: "hover" | "selected"): HTMLDivElement {
  const d = pane.ownerDocument.createElement("div");
  d.dataset.pick = kind;
  d.hidden = true;
  d.style.cssText = `position:absolute;z-index:30;pointer-events:none;border-radius:3px;outline:${kind === "hover" ? "1.5px dashed" : "2px solid"} var(--primary);background:color-mix(in oklab, var(--primary) ${kind === "hover" ? 8 : 12}%, transparent)`;
  const tag = pane.ownerDocument.createElement("span");
  tag.style.cssText = "position:absolute;left:-2px;bottom:100%;margin-bottom:3px;max-width:22rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:4px;padding:1px 6px;font:500 11px/18px var(--font-sans, system-ui);background:var(--primary);color:var(--primary-foreground)";
  d.append(tag);
  pane.append(d);
  return d;
}

function place(b: HTMLDivElement, el: Element, text: string) {
  const r = el.getBoundingClientRect();
  if (!el.isConnected || (!r.width && !r.height)) { b.hidden = true; return; }
  // A Tablet or Phone preview is centred in the pane and can be scaled down: the page's
  // coordinates move and scale with the frame.
  const frame = el.ownerDocument.defaultView?.frameElement as HTMLElement | null | undefined, f = frame?.getBoundingClientRect(), p = b.parentElement?.getBoundingClientRect();
  const s = frame ? frameScale(frame) : 1;
  const dx = f && p ? f.left - p.left + frame!.clientLeft * s : 0, dy = f && p ? f.top - p.top + frame!.clientTop * s : 0;
  const top = r.top * s + dy;
  Object.assign(b.style, { left: `${r.left * s + dx}px`, top: `${top}px`, width: `${r.width * s}px`, height: `${r.height * s}px` });
  const tag = b.firstChild as HTMLSpanElement;
  tag.textContent = text;
  // Near the top edge the label goes inside the box.
  Object.assign(tag.style, top < 22 ? { bottom: "auto", top: "2px", left: "2px", marginBottom: "0" } : { top: "auto", bottom: "100%", left: "-2px", marginBottom: "3px" });
  b.hidden = false;
}

const fiberOf = (el: Element) => getFiberFromHostInstance(el) as Fiber | null;

/** The component that made this element: its owner (a server component's name too), else the nearest one above it. */
function componentOf(fiber: Fiber | null): string | undefined {
  const owner = (fiber as { _debugOwner?: { name?: unknown; type?: unknown } } | null)?._debugOwner;
  const named = typeof owner?.name === "string" ? owner.name : owner?.type ? getDisplayName(owner.type) : null;
  if (named && !INTERNAL.test(named)) return named;
  return ownersOf(fiber)[0];
}

function ownersOf(fiber: Fiber | null): string[] {
  const out: string[] = [];
  for (let f = fiber?.return ?? null, i = 0; f && out.length < 5 && i < 80; f = f.return, i++) {
    if (!isCompositeFiber(f)) continue;
    const n = getDisplayName(f.type);
    if (n && !INTERNAL.test(n) && out.at(-1) !== n) out.push(n);
  }
  return out;
}

function tagOf(el: Element): string {
  const cls = [...el.classList].slice(0, 3).map((c) => `.${c}`).join("");
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}${text ? ` "${text.slice(0, 40)}${text.length > 40 ? "…" : ""}"` : ""}`;
}

function label(el: Element): string {
  const c = componentOf(fiberOf(el));
  const t = el.tagName.toLowerCase();
  return c ? `${c} · ${t}` : t;
}

function pathOf(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e.tagName !== "BODY" && parts.length < 6; e = e.parentElement) {
    const cls = e.classList[0] ? `.${e.classList[0]}` : "";
    parts.unshift(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : cls}`);
  }
  return parts.join(" > ");
}

async function sourceOf(fiber: Fiber | null, win: Window) {
  // The page's own fetch: its maps are same-origin, behind the preview's Service Worker.
  const fetchIn = (u: string, i?: RequestInit) => win.fetch(u, i);
  for (let f = fiber, i = 0; f && i < 6; f = f.return, i++) {
    const s = await getSource(f, true, fetchIn).catch(() => null);
    if (s?.fileName && !/node_modules|next\/dist|\.next\//.test(s.fileName)) return { file: appPath(s.fileName), line: s.lineNumber, col: s.columnNumber };
  }
  return null;
}

/** The app files behind the element and the components around it (inner first), for a text edit. */
async function sourceFilesOf(fiber: Fiber | null, win: Window): Promise<string[]> {
  const fetchIn = (u: string, i?: RequestInit) => win.fetch(u, i);
  const out: string[] = [];
  for (let f = fiber, i = 0; f && i < 12 && out.length < 4; f = f.return, i++) {
    const s = await getSource(f, true, fetchIn).catch(() => null);
    if (!s?.fileName || /node_modules|next\/dist|\.next\//.test(s.fileName)) continue;
    const file = appPath(s.fileName);
    if (!out.includes(file)) out.push(file);
  }
  return out;
}

/** A small JPEG of the element (at most 480 x 320), for the model to see what was picked. */
async function crop(el: Element) {
  try {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return undefined;
    const scale = Math.min(1, 480 / r.width, 320 / r.height);
    const { domToJpeg } = await import("modern-screenshot");
    const url = await domToJpeg(el, { scale, quality: 0.8, backgroundColor: el.ownerDocument.defaultView?.getComputedStyle(el.ownerDocument.body).backgroundColor || "#fff" });
    const data = url.slice(url.indexOf(",") + 1);
    return { data, mimeType: "image/jpeg", url, name: PICK_IMAGE };
  } catch {
    return undefined;
  }
}

/** The pick under way, so a double click's two clicks (and its fallback) read an element once. */
let picking: { el: Element; done: Promise<void> } | null = null;

function pick(el: Element, pane: HTMLElement): Promise<void> {
  if (picking?.el === el) return picking.done;
  const done = readPick(el, pane).finally(() => { if (picking?.done === done) picking = null; });
  picking = { el, done };
  return done;
}

async function readPick(el: Element, pane: HTMLElement) {
  const win = el.ownerDocument.defaultView ?? window;
  const fiber = fiberOf(el);
  const [src, image] = await Promise.all([sourceOf(fiber, win), crop(el)]);
  let route = "/";
  try { route = win.location.pathname.replace(/^\/(preview|instant)/, "") || "/"; } catch {}
  const html = el.outerHTML.replace(/\s+/g, " ");
  const p: Picked = {
    ...(src ?? {}),
    component: componentOf(fiber),
    owners: ownersOf(fiber),
    tag: tagOf(el),
    path: pathOf(el),
    text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    html: html.length > 1500 ? html.slice(0, 1500) + "…" : html,
    route,
    ...(image ? { image } : {}),
  };
  setPick(p);
  showSelected(el, pane);
}

/** The picked element stays outlined while its chip is in the composer. */
function showSelected(el: Element, pane: HTMLElement) {
  selected?.off();
  const b = box(pane, "selected");
  const win = el.ownerDocument.defaultView;
  const text = label(el);
  const update = () => place(b, el, text);
  update();
  win?.addEventListener("scroll", update, true);
  win?.addEventListener("resize", update);
  const offPick = onPickChange(() => { if (!currentPick()) off(); });
  const off = () => {
    win?.removeEventListener("scroll", update, true);
    win?.removeEventListener("resize", update);
    offPick();
    b.remove();
    if (selected?.box === b) selected = null;
  };
  selected = { el, box: b, off };
  // A rebuild or a navigation replaces the page, and the element with it.
  previewFrame()?.iframe.addEventListener("load", off, { once: true });
}
