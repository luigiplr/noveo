// Visual edit's element picker: hover the preview to outline an element, click to pick it.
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
import { getState, previewFrame, reload } from "./factory";
import { appPath, currentPick, onPickChange, setPick, setPicking, type Picked } from "./selection";

/** Next.js's and React's own wrappers: not what a person means by "this component". */
const INTERNAL = /^(Inner|Outer)LayoutRouter$|^RenderFromTemplateContext$|ScrollAndFocusHandler$|Boundary(Handler)?$|^HTTPAccessFallback|^(App)?Router$|^HotReload$|^ServerRoot$|^Root$|^AppDevOverlay|^ReactDevOverlay|^Head(Manager)?$|^Segment|Provider$|^Suspense$|^Fragment$|^StrictMode$|^ClientPageRoot$|^ClientSegmentRoot$|^MetadataBoundary|^ViewportBoundary|^OutletBoundary|^__next|^PathnameContextProviderAdapter$|^Inner$|^App$/;

let stopCurrent: (() => void) | null = null;
let selected: { el: Element; box: HTMLDivElement; off: () => void } | null = null;

/** Turns the picker on: the next click in the preview picks an element (Escape cancels). */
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

  const move = (e: Event) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el || el === doc?.documentElement || el === doc?.body) { hover.hidden = true; return; }
    place(hover, el, label(el));
  };
  // Every press in the page is the picker's, so the app's own handlers never run on it.
  const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  const click = (e: Event) => {
    swallow(e);
    const el = e.target instanceof Element ? e.target : null;
    if (!el) return;
    stop();
    void pick(el, pane);
  };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { swallow(e); stop(); } };
  const bind = () => {
    unbind();
    try { doc = iframe.contentDocument; } catch { doc = null; }
    if (!doc) return;
    style = doc.createElement("style");
    style.textContent = "*,*::before,*::after{cursor:crosshair!important}";
    doc.head?.append(style);
    doc.addEventListener("pointermove", move, true);
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick", "submit"]) doc.addEventListener(t, swallow, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("keydown", key, true);
  };
  const unbind = () => {
    if (!doc) return;
    style?.remove();
    doc.removeEventListener("pointermove", move, true);
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick", "submit"]) doc.removeEventListener(t, swallow, true);
    doc.removeEventListener("click", click, true);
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

export function stopPicking() { stopCurrent?.(); }

/** An outline over the preview, in the pane (the frame fills it, so their coordinates agree). */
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
  Object.assign(b.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const tag = b.firstChild as HTMLSpanElement;
  tag.textContent = text;
  // Near the top edge the label goes inside the box.
  Object.assign(tag.style, r.top < 22 ? { bottom: "auto", top: "2px", left: "2px", marginBottom: "0" } : { top: "auto", bottom: "100%", left: "-2px", marginBottom: "3px" });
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

/** A small JPEG of the element (at most 480 x 320), for the model to see what was picked. */
async function crop(el: Element) {
  try {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return undefined;
    const scale = Math.min(1, 480 / r.width, 320 / r.height);
    const { domToJpeg } = await import("modern-screenshot");
    const url = await domToJpeg(el, { scale, quality: 0.8, backgroundColor: el.ownerDocument.defaultView?.getComputedStyle(el.ownerDocument.body).backgroundColor || "#fff" });
    const data = url.slice(url.indexOf(",") + 1);
    return { data, mimeType: "image/jpeg", url, name: "Selected element" };
  } catch {
    return undefined;
  }
}

async function pick(el: Element, pane: HTMLElement) {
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
    html: html.length > 600 ? html.slice(0, 600) + "…" : html,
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
