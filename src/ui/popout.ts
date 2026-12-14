// Panes in their own windows. A popped pane keeps running in this page's JS realm: its DOM
// (a host element React renders into through a portal) moves into a same-origin popup, or a
// Document Picture-in-Picture window when kept on top, and moves back when that window
// closes. Nothing remounts, so the agent session, the terminals and the VM connection carry on.
// The popup gets this page's stylesheets and theme class, kept in sync (HMR, theme toggles).
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/** A built-in pane, or a package's (`ext:<package id>#<pane id>`, src/ext/contributions.ts). */
export type PaneId = "preview" | "linux" | "files" | "devtools" | `ext:${string}`;
export type PopKind = "window" | "pip";

export const PANE_TITLES: Record<PaneId, string> = {
  preview: "Preview",
  linux: "Terminal",
  files: "Editor",
  devtools: "DevTools",
};
/** A package's pane names itself when its tab first shows. */
export const setPaneTitle = (id: `ext:${string}`, title: string) => { PANE_TITLES[id] = title; };

type Popped = { win: Window; kind: PopKind; header: HTMLElement; body: HTMLElement; stop: () => void };
type Slot = { host: HTMLElement };

const popped = new Map<PaneId, Popped>();
const slots = new Map<PaneId, Slot>();
const listeners = new Set<() => void>();
/** What React reads: a new object on every change (the React Compiler memoizes on identity). */
export type PopoutState = {
  has(id: PaneId): boolean;
  kind(id: PaneId): PopKind | null;
  header(id: PaneId): HTMLElement | null;
  /** Where the pane goes in its popup. */
  body(id: PaneId): HTMLElement | null;
  win(id: PaneId): Window | null;
  reopen: PaneId[];
};
const snapshot = (): PopoutState => {
  const now = new Map(popped);
  return {
    has: (id) => now.has(id),
    kind: (id) => now.get(id)?.kind ?? null,
    header: (id) => now.get(id)?.header ?? null,
    body: (id) => now.get(id)?.body ?? null,
    win: (id) => now.get(id)?.win ?? null,
    reopen: reopenable.filter((id) => !now.has(id)),
  };
};
let state: PopoutState;
const emit = () => { state = snapshot(); for (const l of listeners) l(); };

const GEOM_KEY = (id: PaneId) => `factory.ui.popout.${id}`;
const OPEN_KEY = "factory.ui.popout.open";

const readJson = <T,>(k: string, fallback: T): T => {
  try { const v = localStorage.getItem(k); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
};
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

/** Panes that were in their own windows when the page last closed (browsers won't reopen them unasked). */
let reopenable: PaneId[] = readJson<PaneId[]>(OPEN_KEY, []).filter((id) => id in PANE_TITLES);
writeJson(OPEN_KEY, []);
state = snapshot();
const saveOpen = () => writeJson(OPEN_KEY, [...popped.keys()]);

export const pipSupported = () => typeof window !== "undefined" && "documentPictureInPicture" in window;

// --- the React side ------------------------------------------------------------------
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });
/** The pop-outs as they are now; re-renders on any change. */
export const usePopouts = () => useSyncExternalStore(subscribe, () => state);
/** For event handlers and code outside React. */
export const isPopped = (id: PaneId) => popped.has(id);
/** Whether any pane is in its own window (it can be seen while this page is hidden). */
export const anyPopped = () => popped.size > 0;
export const poppedWindow = (id: PaneId) => popped.get(id)?.win ?? null;
export const paneHost = (id: PaneId) => slots.get(id)?.host ?? null;
export function dismissReopen() { reopenable = []; emit(); }

/**
 * A pane's host element: react-reverse-portal's portal node, which PopoutSlot renders into
 * once and places (OutPortal) on the page or in the popup.
 */
export function registerSlot(id: PaneId, host: HTMLElement) {
  slots.set(id, { host });
  return () => { if (slots.get(id)?.host === host) slots.delete(id); };
}

// --- elements that care which window they are in -------------------------------------
type Watch = { el: Element; cb: () => void; ro?: ResizeObserver; realm?: Window };
const watches = new Set<Watch>();

/**
 * Calls `cb` when `el` changes size, in whichever window it is in (a ResizeObserver only
 * reports elements in its own window, so it is made again on a move), and right after a move.
 */
export function watchLayout(el: Element, cb: () => void): () => void {
  const w: Watch = { el, cb };
  watches.add(w);
  observe(w);
  return () => { w.ro?.disconnect(); watches.delete(w); };
}
function observe(w: Watch) {
  const realm = w.el.ownerDocument.defaultView;
  if (!realm || realm === w.realm) return;
  w.ro?.disconnect();
  w.realm = realm;
  w.ro = new (realm).ResizeObserver(() => w.cb());
  w.ro.observe(w.el);
}
function moved(host: HTMLElement) {
  for (const w of watches) {
    if (!host.contains(w.el)) continue;
    observe(w);
    try { w.cb(); } catch (e) { console.error("[popout]", e); }
  }
}

/** Before the host changes document: moving an iframe reloads it, so from where it is now, not where it began. */
function beforeMove(id: PaneId) {
  const host = slots.get(id)?.host;
  if (!host) return;
  for (const f of host.querySelectorAll("iframe")) {
    try {
      const href = f.contentWindow?.location.href;
      if (href && href !== "about:blank" && href !== f.src) f.src = href;
    } catch {}
  }
}
/** After PopoutSlot moved the host (its OutPortal mounted elsewhere): observers follow, layouts refit. */
export function afterMove(id: PaneId) {
  const host = slots.get(id)?.host;
  if (host) requestAnimationFrame(() => moved(host));
}
/** Re-renders now, so the host has moved by the time the caller goes on (closes the window, say). */
const emitNow = () => flushSync(emit);

// --- opening and closing --------------------------------------------------------------
const ICON = () => document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href ?? "";

/** Moves a pane into its own window. Call from a click or key press (popups need one). */
export async function popOut(id: PaneId, kind: PopKind = "window"): Promise<boolean> {
  const s = slots.get(id);
  if (!s) return false;
  const open = popped.get(id);
  if (open) { open.win.focus(); return true; }
  const g = readJson<{ x?: number; y?: number; w: number; h: number } | null>(GEOM_KEY(id), null);
  const rect = s.host.getBoundingClientRect();
  const w = Math.round(g?.w ?? Math.max(480, rect?.width || 960));
  const h = Math.round(g?.h ?? Math.max(360, (rect?.height || 600) + 40));
  let win: Window | null = null;
  if (kind === "pip" && pipSupported()) {
    try {
      win = await (window as Window & { documentPictureInPicture?: { requestWindow(o: { width: number; height: number }): Promise<Window> } }).documentPictureInPicture!.requestWindow({ width: w, height: h });
    } catch (e) {
      console.warn("[popout] picture-in-picture", e);
    }
  }
  if (!win) {
    kind = "window";
    const x = g?.x ?? window.screenX + window.outerWidth - w - 24;
    const y = g?.y ?? window.screenY + 64;
    win = window.open("", `v0id-${id}`, `popup,width=${w},height=${h},left=${Math.round(x)},top=${Math.round(y)}`);
  }
  if (!win) return false;
  reopenable = reopenable.filter((r) => r !== id);

  const doc = win.document;
  doc.title = `noveo · ${PANE_TITLES[id]}`;
  const stopHead = mirrorHead(doc);
  const icon = doc.createElement("link");
  icon.rel = "icon";
  icon.href = ICON();
  doc.head.append(icon);
  const base = doc.createElement("style");
  base.textContent = "html,body{height:100%;margin:0;overflow:hidden}";
  doc.head.append(base);
  doc.body.innerHTML = "";
  const root = doc.createElement("div");
  root.className = "flex h-full flex-col bg-background text-foreground";
  const header = doc.createElement("div");
  const body = doc.createElement("div");
  body.className = "relative min-h-0 flex-1";
  root.append(header, body);
  doc.body.append(root);

  // The preview's page talks to its parent: the guest WebSocket shim (src/guestws.ts) and the
  // instant build's error reports. Its parent is now this popup, so lend it the hook and pass
  // the messages on to this page.
  (win as Window & { __factoryWS?: unknown }).__factoryWS = (window as Window & { __factoryWS?: unknown }).__factoryWS;
  const relay = (e: MessageEvent) => {
    if (e.data?.type === "instant-error") window.dispatchEvent(new MessageEvent("message", { data: e.data, source: e.source, origin: e.origin }));
  };
  win.addEventListener("message", relay);

  const keepGeom = () => {
    if (kind !== "window" || win.closed) return;
    writeJson(GEOM_KEY(id), { x: win.screenX, y: win.screenY, w: win.outerWidth, h: win.outerHeight });
  };
  const timer = window.setInterval(() => {
    if (win.closed) bringBack(id);
    else keepGeom();
  }, 1000);
  const onGone = () => { keepGeom(); bringBack(id); };
  win.addEventListener("pagehide", onGone);
  win.addEventListener("resize", keepGeom);
  // A key press in the popup doesn't reach this page: ⌘⇧P there brings the pane back.
  const onKey = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      e.stopPropagation();
      bringBack(id);
    }
  };
  win.addEventListener("keydown", onKey, true);

  popped.set(id, {
    win,
    kind,
    header,
    body,
    stop: () => {
      clearInterval(timer);
      stopHead();
      try { win.removeEventListener("pagehide", onGone); win.removeEventListener("keydown", onKey, true); win.removeEventListener("message", relay); } catch {}
    },
  });
  beforeMove(id);
  saveOpen();
  emitNow();
  win.focus();
  return true;
}

/** Puts a popped pane back in its place on this page and closes its window. */
export function bringBack(id: PaneId) {
  const p = popped.get(id);
  if (!p) return;
  popped.delete(id);
  p.stop();
  beforeMove(id);
  saveOpen();
  emitNow();
  try { if (!p.win.closed) p.win.close(); } catch {}
  window.focus();
}

// This page going away takes its pop-outs with it (their DOM belongs to this realm). The
// list stays saved, so the next load can offer to reopen them.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    const open = [...popped.keys()];
    for (const p of popped.values()) { try { p.stop(); p.win.close(); } catch {} }
    writeJson(OPEN_KEY, open);
  });
}

// --- styles and theme -----------------------------------------------------------------
/** Copies this page's <html> attributes and stylesheets into `doc`, and keeps them in sync. */
function mirrorHead(doc: Document): () => void {
  const src = document;
  const copyAttrs = () => {
    const to = doc.documentElement, from = src.documentElement;
    for (const a of [...to.attributes]) if (!from.hasAttribute(a.name)) to.removeAttribute(a.name);
    for (const a of [...from.attributes]) if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
    to.dataset.popout = "";
  };
  copyAttrs();
  const baseEl = doc.createElement("base");
  baseEl.href = location.href;
  doc.head.append(baseEl);

  const clones = new Map<Node, HTMLElement>();
  const isSheet = (n: Node): n is HTMLStyleElement | HTMLLinkElement =>
    n instanceof HTMLStyleElement || (n instanceof HTMLLinkElement && /\bstylesheet\b/.test(n.rel));
  const text = (s: HTMLStyleElement) => {
    // A sheet filled through the CSSOM (insertRule) has rules but no text.
    if (s.textContent || !s.sheet) return s.textContent ?? "";
    try { return [...s.sheet.cssRules].map((r) => r.cssText).join("\n"); } catch { return ""; }
  };
  const add = (n: HTMLStyleElement | HTMLLinkElement) => {
    if (clones.has(n)) return;
    const c = doc.importNode(n, false) as HTMLElement;
    if (n instanceof HTMLStyleElement) c.textContent = text(n);
    clones.set(n, c);
    doc.head.append(c);
  };
  const sync = () => {
    for (const n of src.querySelectorAll("style, link[rel~=stylesheet]")) if (isSheet(n)) add(n);
    for (const [n, c] of clones) {
      if (!n.isConnected) { c.remove(); clones.delete(n); continue; }
      if (n instanceof HTMLStyleElement) { const t = text(n); if (c.textContent !== t) c.textContent = t; }
      else if (n instanceof HTMLLinkElement && (c as HTMLLinkElement).href !== n.href) (c as HTMLLinkElement).href = n.href;
    }
  };
  sync();
  let queued = false;
  const later = () => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; sync(); }); } };
  const mo = new MutationObserver(later);
  mo.observe(src.head, { childList: true, subtree: true, characterData: true, attributes: true });
  mo.observe(src.body, { childList: true });
  const ao = new MutationObserver(copyAttrs);
  ao.observe(src.documentElement, { attributes: true });
  // CSSOM changes have no mutation: look again now and then.
  const poll = window.setInterval(sync, 2000);
  return () => { mo.disconnect(); ao.disconnect(); clearInterval(poll); };
}
