// Visual edit's element picker: hover the preview to outline an element, click to pick it, and
// double-click a bit of text to change it in place. A pick opens the design panel
// (design/session.ts), which writes its changes into the source through quickEdit.ts.
// Alt and the arrow keys move to the parent, a child or a sibling; Escape lets go.
// Loaded only when the picker is first turned on. The element's source location comes from
// bippy (MIT, by Aiden Bai): it reads React's fiber for a DOM node, and maps React 19's JSX
// stacks (_debugStack) through the bundle's source maps to the app's file:line. That works for
// both builds without changing the project: next dev serves its own maps, and the in-tab build
// (src/instant.ts) writes one from the first pick on. Server components' elements carry
// server-side stacks the browser can't map; for those the pick names the component and gives
// the DOM context instead.
import { getDisplayName, getFiberFromHostInstance, isCompositeFiber, isHostFiber, type Fiber } from "bippy";
import { getSource } from "bippy/source";
import { wantSourceMaps } from "@/instant";
import { getState, previewFrame, reload } from "./factory";
import { frameScale } from "./previewDevice";
import { appPath, currentPick, onPickChange, PICK_IMAGE, setPick, setPicking, type Picked } from "./selection";
import * as design from "./design/session";
import { present } from "@/collab/session";
import { routeOf as pageRoute, selectorOf } from "@/comments/anchor";

/** Your pick, for the others in a shared session (they see its outline; src/components/factory/collab/RemotePicks.tsx). */
function sharePick(el: Element | null) {
  if (!el) { present("pick", null); return; }
  let route = "/";
  try { route = pageRoute(el.ownerDocument.location.pathname); } catch {}
  present("pick", { route, selector: selectorOf(el), label: label(el), at: Date.now() });
}

/** Next.js's and React's own wrappers: not what a person means by "this component". */
const INTERNAL = /^(Inner|Outer)LayoutRouter$|^RenderFromTemplateContext$|ScrollAndFocusHandler$|Boundary(Handler)?$|^HTTPAccessFallback|^(App)?Router$|^HotReload$|^ServerRoot$|^Root$|^AppDevOverlay|^ReactDevOverlay|^Head(Manager)?$|^Segment|Provider$|^Suspense$|^Fragment$|^StrictMode$|^ClientPageRoot$|^ClientSegmentRoot$|^MetadataBoundary|^ViewportBoundary|^OutletBoundary|^__next|^PathnameContextProviderAdapter$|^Inner$|^App$/;

let stopCurrent: (() => void) | null = null;
let selected: { el: Element; box: HTMLDivElement; off: (keepDesign?: boolean) => void } | null = null;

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
  // The hovered element's parent, faintly: what Alt+↑ (or a click on its padding) would take.
  const parent = box(pane, "parent");
  let doc: Document | null = null;
  let style: HTMLStyleElement | null = null;
  /** The text being edited in place (a double click), which takes the keys and presses meanwhile. */
  let edit: TextEdit | null = null;
  const inEdit = (e: Event) => !!edit && edit.el.contains(e.target as Node | null);

  const move = (e: Event) => {
    const el = elementOf(e.target);
    if (edit || !el || el === doc?.documentElement || el === doc?.body) { hover.hidden = true; parent.hidden = true; return; }
    place(hover, el, hoverLabel(el));
    const up = el.parentElement;
    if (up && up !== doc?.body && up !== doc?.documentElement) place(parent, up, ""); else parent.hidden = true;
  };
  const leave = () => { hover.hidden = true; parent.hidden = true; };
  // Every press in the page is the picker's, so the app's own handlers never run on it.
  const swallow = (e: Event) => { if (inEdit(e)) return; e.preventDefault(); e.stopPropagation(); };
  const click = (e: Event) => {
    if (inEdit(e)) return;
    swallow(e);
    edit?.cancel();
    // The press is swallowed, so focus would stay where it was (the chat box): the page takes it, and with it Esc.
    try { doc?.defaultView?.focus(); } catch {}
    const el = elementOf(e.target);
    if (el) void pick(el, pane);
  };
  const dblclick = (e: Event) => {
    if (inEdit(e)) return;
    swallow(e);
    const el = elementOf(e.target) as HTMLElement | null;
    if (!el || edit || !textNodeOf(el)) return;
    hover.hidden = true;
    parent.hidden = true;
    edit = editText(el, pane, () => { edit = null; });
  };
  const key = (e: KeyboardEvent) => {
    if (edit) { edit.key(e); return; }
    const typing = isTyping(e.target);
    // A menu, list or dialog open over the app takes its own Escape.
    if (typing || (e.target as Element | null)?.closest?.("[data-radix-popper-content-wrapper],[role=dialog],[role=menu],[role=listbox]")) return;
    if (e.key === "Escape") {
      swallow(e);
      // The first Escape lets go of the pick, the next one stops selecting.
      if (currentPick() || selected) deselect(); else stop();
      return;
    }
    const el = selected?.el;
    if (!el) return;
    if (e.altKey && e.key.startsWith("Arrow")) {
      const next = e.key === "ArrowUp" ? el.parentElement : e.key === "ArrowDown" ? el.firstElementChild : e.key === "ArrowLeft" ? el.previousElementSibling : el.nextElementSibling;
      if (next && next !== doc?.body && next !== doc?.documentElement) { swallow(e); void pick(next, pane); }
      return;
    }
    // Undo and redo for the design panel's changes, pressed in the page.
    if ((e.metaKey || e.ctrlKey) && /^[zy]$/i.test(e.key) && (e.target as Node | null)?.ownerDocument === el.ownerDocument) {
      swallow(e);
      void (e.shiftKey || e.key.toLowerCase() === "y" ? design.redo() : design.undo());
    }
  };
  const bind = () => {
    unbind();
    try { doc = iframe.contentDocument; } catch { doc = null; }
    if (!doc) return;
    style = doc.createElement("style");
    style.textContent = "*,*::before,*::after{cursor:crosshair!important}[data-noveo-editing],[data-noveo-editing] *{cursor:text!important}";
    doc.head?.append(style);
    doc.addEventListener("pointermove", move, true);
    doc.documentElement.addEventListener("pointerleave", leave);
    for (const t of SWALLOWED) doc.addEventListener(t, swallow, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("dblclick", dblclick, true);
    doc.addEventListener("keydown", key, true);
    reacquire(doc, pane);
  };
  const unbind = () => {
    edit?.cancel();
    if (!doc) return;
    style?.remove();
    doc.removeEventListener("pointermove", move, true);
    doc.documentElement.removeEventListener("pointerleave", leave);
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
    parent.remove();
    stopCurrent = null;
    design.clear();
    sharePick(null);
    setPicking(false);
  };
  bind();
  iframe.addEventListener("load", bind); // a navigation or a rebuild replaces the document
  pane.ownerDocument.addEventListener("keydown", key, true);
  stopCurrent = stop;
}

/** A key pressed in a text field is the field's. */
const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && el.nodeType === Node.ELEMENT_NODE && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
};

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
 * Makes the element's text editable where it is. Enter hands it to the design panel, which shows
 * it and writes it into the source; Escape or leaving it puts the old text back. The element's own
 * text node is kept, so React's hold on it stays good; the attribute comes off again either way.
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
    if (text === null || !text.trim() || text.trim() === old.trim()) return;
    const save = () => design.setElementText(text.replace(/\s+/g, " ").trim());
    // The double click's first click picked it already: the new text goes in this frame, with no flash of the old.
    if (design.selectedElement() === el) save();
    else void pick(el, pane).then(save);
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

export function stopPicking() { stopCurrent?.(); }

/** Lets go of the picked element: its outline, its chip and the design panel. */
export function deselect() {
  setPick(null);
  selected?.off();
}

/** An outline over the preview, in the pane (place() adds where the frame sits in it). */
function box(pane: HTMLElement, kind: "hover" | "selected" | "parent"): HTMLDivElement {
  const d = pane.ownerDocument.createElement("div");
  d.dataset.pick = kind;
  d.hidden = true;
  d.style.cssText = kind === "parent"
    ? "position:absolute;z-index:29;pointer-events:none;border-radius:4px;outline:1px dashed color-mix(in oklab, var(--primary) 40%, transparent)"
    : `position:absolute;z-index:30;pointer-events:none;border-radius:3px;outline:${kind === "hover" ? "1.5px dashed" : "2px solid"} var(--primary);background:color-mix(in oklab, var(--primary) ${kind === "hover" ? 8 : 12}%, transparent)`;
  if (kind === "parent") { pane.append(d); return d; }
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
  const tag = b.firstChild as HTMLSpanElement | null;
  if (tag) {
    tag.textContent = text;
    // Near the top edge the label goes inside the box, at its right: the agent's cursor rests top left.
    Object.assign(tag.style, top < 22
      ? { bottom: "auto", top: "2px", left: "auto", right: "2px", marginBottom: "0" }
      : { top: "auto", bottom: "100%", left: "-2px", right: "auto", marginBottom: "3px" });
  }
  b.hidden = false;
}

const fiberOf = (el: Element) => getFiberFromHostInstance(el);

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

/** The hover's tag: the components around it, then the element. "WeatherApp › Card › button "A month ago"". */
function hoverLabel(el: Element): string {
  const fiber = fiberOf(el);
  const c = componentOf(fiber);
  const outer = ownersOf(fiber).filter((o) => o !== c).slice(0, 1);
  const text = textNodeOf(el) ? (el.textContent ?? "").replace(/\s+/g, " ").trim() : "";
  const own = `${c ? `${c} · ` : ""}${el.tagName.toLowerCase()}${text ? ` "${text.length > 24 ? `${text.slice(0, 24)}…` : text}"` : ""}`;
  return [...outer, own].join(" › ");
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
  // Already the panel's: picking it again changes nothing (and keeps its burst of edits going).
  if (selected?.el === el && design.selectedElement() === el) return Promise.resolve();
  const done = readPick(el, pane).finally(() => { if (picking?.done === done) picking = null; });
  picking = { el, done };
  return done;
}

async function readPick(el: Element, pane: HTMLElement) {
  const win = el.ownerDocument.defaultView ?? window;
  const fiber = fiberOf(el);
  // The outline and the design panel come at once; the source and the crop follow.
  showSelected(el, pane);
  design.select({
    el: el as HTMLElement,
    component: componentOf(fiber),
    sources: sourcesOf(fiber, el, win),
    files: sourceFilesOf(fiber, win),
    labelOf: label,
    pick: (next) => void pick(next, pane),
  });
  const [src, image] = await Promise.all([sourceOf(fiber, win), crop(el)]);
  if (selected?.el !== el) return; // another pick came first
  let route = "/";
  try { route = win.location.pathname.replace(/^\/(preview|instant)/, "") || "/"; } catch {}
  const html = el.outerHTML.replace(/\s+/g, " ");
  const p: Picked = {
    ...src,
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
}

const isApp = (file?: string) => !!file && !/node_modules|next\/dist|\.next\//.test(file);

/** The fiber's first host element below it: the DOM node a component renders as its root. */
function firstHost(f: Fiber): Fiber | null {
  let c = f.child;
  for (let i = 0; c && i < 40; i++, c = c.child) if (isHostFiber(c)) return c;
  return null;
}

/**
 * Where the element is written: its own JSX, then each component that renders it as its root,
 * where that component is used (a <Button> on the page, an <Image>). Inner first.
 */
async function sourcesOf(fiber: Fiber | null, el: Element, win: Window): Promise<design.SourceHit[]> {
  if (!fiber) return [];
  const fetchIn = (u: string, i?: RequestInit) => win.fetch(u, i);
  const out: design.SourceHit[] = [];
  const own = await getSource(fiber, true, fetchIn).catch(() => null);
  if (own && isApp(own.fileName)) out.push({ file: appPath(own.fileName), line: own.lineNumber, col: own.columnNumber, name: el.tagName.toLowerCase(), host: true });
  for (let f = fiber.return, i = 0; f && i < 10 && out.length < 4; f = f.return, i++) {
    if (isHostFiber(f) || firstHost(f) !== fiber) break;
    if (!isCompositeFiber(f)) continue;
    const name = getDisplayName(f.type);
    if (!name || INTERNAL.test(name)) continue;
    const s = await getSource(f, true, fetchIn).catch(() => null);
    if (s && isApp(s.fileName)) out.push({ file: appPath(s.fileName), line: s.lineNumber, col: s.columnNumber, name, host: false });
  }
  return out;
}

/** Child positions from <body> down to the element, to find it again in a reloaded page. */
function indexPath(el: Element): number[] {
  const out: number[] = [];
  for (let e: Element | null = el; e && e.parentElement && e.tagName !== "BODY"; e = e.parentElement) out.unshift([...e.parentElement.children].indexOf(e));
  return out;
}

function byIndexPath(doc: Document, path: number[], tag: string): Element | null {
  let e: Element | null = doc.body;
  for (const i of path) e = e?.children[i] ?? null;
  return e && e !== doc.body && e.tagName === tag ? e : null;
}

/** What to look for after a reload: the picked element's place, tag and route. */
let lost: { path: number[]; tag: string; route: string } | null = null;
const routeOf = (doc: Document) => { try { return doc.location.pathname; } catch { return ""; } };

/** A hot reload or a rebuild replaced the page: the pick moves to the same element in the new one. */
function reacquire(doc: Document, pane: HTMLElement) {
  if (!lost || routeOf(doc) !== lost.route || !design.selectedElement()) return;
  const el = byIndexPath(doc, lost.path, lost.tag);
  if (!el) return;
  showSelected(el, pane, true);
  design.rebind(el as HTMLElement);
}

/**
 * The picked element's outline, while its chip is in the composer. It follows the element when
 * the page scrolls, resizes or changes, and the element itself when a hot reload replaces it.
 */
function showSelected(el: Element, pane: HTMLElement, rebinding = false) {
  selected?.off(rebinding);
  const b = box(pane, "selected");
  const doc = el.ownerDocument, win = doc.defaultView;
  let current = el;
  let text = label(el);
  let frame = 0, readings: number | undefined;
  const update = () => {
    frame = 0;
    if (!current.isConnected) {
      const again = lost && byIndexPath(doc, lost.path, lost.tag);
      if (!again) { b.hidden = true; return; }
      current = again;
      if (selected?.box === b) selected.el = again;
      ro?.disconnect(); ro?.observe(again);
      text = label(again);
      design.rebind(again as HTMLElement);
    }
    place(b, current, text);
    // The panel's readings (computed sizes, classes) follow the page, a little behind.
    clearTimeout(readings);
    readings = window.setTimeout(design.refresh, 200);
  };
  const soon = () => { frame ||= requestAnimationFrame(update); };
  lost = { path: indexPath(el), tag: el.tagName, route: routeOf(doc) };
  update();
  win?.addEventListener("scroll", soon, true);
  win?.addEventListener("resize", soon);
  const RO = (win)?.ResizeObserver;
  const ro = RO ? new RO(soon) : null;
  ro?.observe(el);
  const mo = win ? new (win).MutationObserver(soon) : null;
  if (doc.body) mo?.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
  let had = !!currentPick();
  const offPick = onPickChange(() => { const now = !!currentPick(); if (had && !now) off(); had = now; });
  const off = (keepDesign = false) => {
    win?.removeEventListener("scroll", soon, true);
    win?.removeEventListener("resize", soon);
    ro?.disconnect();
    mo?.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(readings);
    offPick();
    b.remove();
    if (selected?.box === b) selected = null;
    if (!keepDesign) { lost = null; design.clear(); sharePick(null); }
  };
  selected = { el, box: b, off };
  if (!rebinding) sharePick(el);
  // A navigation or a rebuild replaces the page: the outline goes with it, and bind() finds the element again.
  previewFrame()?.iframe.addEventListener("load", () => { if (selected?.box === b) off(true); }, { once: true });
}
