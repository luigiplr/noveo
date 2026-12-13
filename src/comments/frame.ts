// Comment mode in the preview's page: the comment cursor, an outline on the element under the
// pointer, and a click that places a pin instead of reaching the app. Like the element picker,
// it listens in the page itself (capture phase), so the page still scrolls as usual; a
// navigation or a rebuild replaces the document, and it binds again on the frame's load.
// Also C, while the preview has focus, to turn comment mode on and off.

/** A speech bubble with its tip at the hot spot (bottom left), white with a dark edge: plain on any page. */
const CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2 22V11a9 9 0 1 1 9 9H2z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>')}") 2 22, crosshair`;
const SWALLOWED = ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick", "submit", "auxclick", "contextmenu"];

const elementOf = (t: EventTarget | null) => ((t as Node | null)?.nodeType === 1 ? (t as Element) : null);

export type ModeHandlers = {
  hover(el: Element | null): void;
  place(el: Element, x: number, y: number): void;
  exit(): void;
};

/** Binds comment mode to the frame's page until the returned function is called. */
export function bindMode(iframe: HTMLIFrameElement, h: ModeHandlers): () => void {
  let doc: Document | null = null;
  let style: HTMLStyleElement | null = null;
  const move = (e: Event) => {
    const el = elementOf(e.target);
    h.hover(!el || el === doc?.documentElement || el === doc?.body ? null : el);
  };
  const out = () => h.hover(null);
  const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  const click = (e: Event) => {
    swallow(e);
    const el = elementOf(e.target);
    const m = e as MouseEvent;
    if (el && el !== doc?.documentElement) h.place(el, m.clientX, m.clientY);
  };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { swallow(e); h.exit(); } };
  const bind = () => {
    unbind();
    try { doc = iframe.contentDocument; } catch { doc = null; }
    if (!doc) return;
    style = doc.createElement("style");
    style.textContent = `*,*::before,*::after{cursor:${CURSOR}!important}`;
    (doc.head ?? doc.documentElement).append(style);
    doc.addEventListener("pointermove", move, true);
    doc.documentElement.addEventListener("pointerleave", out);
    for (const t of SWALLOWED) doc.addEventListener(t, swallow, true);
    doc.addEventListener("click", click, true);
    doc.addEventListener("keydown", key, true);
  };
  const unbind = () => {
    if (!doc) return;
    style?.remove();
    doc.removeEventListener("pointermove", move, true);
    doc.documentElement.removeEventListener("pointerleave", out);
    for (const t of SWALLOWED) doc.removeEventListener(t, swallow, true);
    doc.removeEventListener("click", click, true);
    doc.removeEventListener("keydown", key, true);
    doc = null;
    h.hover(null);
  };
  bind();
  iframe.addEventListener("load", bind);
  return () => { unbind(); iframe.removeEventListener("load", bind); };
}

const typing = (t: EventTarget | null) => {
  const el = elementOf(t) as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));
};

/** C toggles comment mode while the preview (its page, or the pane around it) has focus. */
export function bindShortcut(iframe: HTMLIFrameElement, pane: HTMLElement, toggle: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== "c" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || typing(e.target)) return;
    e.preventDefault();
    toggle();
  };
  const onPaneKey = (e: KeyboardEvent) => { if (pane.contains(e.target as Node)) onKey(e); };
  let win: Window | null = null;
  const attach = () => {
    try { win?.removeEventListener("keydown", onKey, true); } catch {}
    try { win = iframe.contentWindow; win?.addEventListener("keydown", onKey, true); } catch { win = null; }
  };
  attach();
  iframe.addEventListener("load", attach);
  pane.ownerDocument.addEventListener("keydown", onPaneKey);
  return () => {
    iframe.removeEventListener("load", attach);
    pane.ownerDocument.removeEventListener("keydown", onPaneKey);
    try { win?.removeEventListener("keydown", onKey, true); } catch {}
  };
}

/**
 * Calls back when the page's layout may have moved its pins: scrolling, resizing, its DOM
 * changing (at most every 100 ms), a navigation. Returns the unsubscribe.
 */
export function watchLayout(iframe: HTMLIFrameElement, pane: HTMLElement, changed: () => void): () => void {
  let raf = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; changed(); }); };
  const soon = () => { if (!timer) timer = setTimeout(() => { timer = undefined; now(); }, 100); };
  let win: Window | null = null;
  let mo: MutationObserver | null = null;
  let ro: ResizeObserver | null = null;
  const detach = () => {
    try { win?.removeEventListener("scroll", now, true); win?.removeEventListener("resize", now); } catch {}
    mo?.disconnect(); ro?.disconnect();
    win = null; mo = null; ro = null;
  };
  const attach = () => {
    detach();
    try {
      win = iframe.contentWindow;
      const doc = iframe.contentDocument;
      if (!win || !doc) return;
      win.addEventListener("scroll", now, { capture: true, passive: true });
      win.addEventListener("resize", now);
      // The page's own realm makes the observers, so they see its nodes.
      const W = win as unknown as { MutationObserver: typeof MutationObserver; ResizeObserver: typeof ResizeObserver };
      mo = new W.MutationObserver(soon);
      mo.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      ro = new W.ResizeObserver(now);
      ro.observe(doc.documentElement);
    } catch { detach(); }
    now();
  };
  const paneRo = new ResizeObserver(now);
  paneRo.observe(pane);
  paneRo.observe(iframe);
  attach();
  iframe.addEventListener("load", attach);
  // A client-side navigation (a Link) changes the route without a load: looked at every second.
  const tick = setInterval(now, 1000);
  return () => {
    detach();
    paneRo.disconnect();
    iframe.removeEventListener("load", attach);
    clearInterval(tick);
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
}
