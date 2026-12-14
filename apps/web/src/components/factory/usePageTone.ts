// The colours iOS gives the status bar and the home indicator's strip over a page, the way Safari
// picks them: the page's theme-color if it has one for the current scheme, else the colour at the
// top (or bottom) edge of what's on screen, so a coloured header carries up under the clock. The
// ink is black on a light colour and white on a dark one. Read from the same-origin preview and
// re-read when the page loads, scrolls, resizes, switches theme or changes its head. No polling.
import { useEffect, useState, type RefObject } from "react";

export type PageTone = { top: string; bottom: string; ink: "black" | "white" };

// Computed colours come back in any syntax (oklch, color(), rgb): a 1×1 canvas turns each into
// bytes, which also tells transparent from opaque. No library parses every CSS colour space.
let px: CanvasRenderingContext2D | null = null;
function rgba(color: string): [number, number, number, number] {
  px ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!px) return [0, 0, 0, 0];
  px.clearRect(0, 0, 1, 1);
  px.fillStyle = "transparent";
  px.fillStyle = color;
  px.fillRect(0, 0, 1, 1);
  const d = px.getImageData(0, 0, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

/** The first opaque background at or above `el`, else null. */
function backgroundAt(win: Window, el: Element | null): string | null {
  for (let e = el; e; e = e.parentElement) {
    const c = win.getComputedStyle(e).backgroundColor;
    if (rgba(c)[3] > 128) return c;
  }
  return null;
}

function themeColor(win: Window, doc: Document): string | null {
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    if (m.content && (!m.media || win.matchMedia(m.media).matches) && rgba(m.content)[3] > 128) return m.content;
  }
  return null;
}

function ink(color: string): PageTone["ink"] {
  const [r = 0, g = 0, b = 0] = rgba(color).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "black" : "white";
}

function read(frame: HTMLIFrameElement): PageTone | null {
  const win = frame.contentWindow, doc = frame.contentDocument;
  if (!win || !doc?.documentElement) return null;
  // Behind a transparent page shows the iframe's own background.
  const fallback = backgroundAt(win, doc.body) ?? getComputedStyle(frame).backgroundColor;
  const x = win.innerWidth / 2, h = win.innerHeight;
  const top = themeColor(win, doc) ?? backgroundAt(win, doc.elementFromPoint(x, 1)) ?? fallback;
  const bottom = backgroundAt(win, doc.elementFromPoint(x, h - 2)) ?? fallback;
  return { top, bottom, ink: ink(top) };
}

const same = (a: PageTone | null, b: PageTone | null) => a?.top === b?.top && a?.bottom === b?.bottom && a?.ink === b?.ink;

/** The preview page's tone while `on` (a Tablet or Phone frame), else null. */
export function usePageTone(frame: RefObject<HTMLIFrameElement | null>, on: boolean): PageTone | null {
  const [tone, setTone] = useState<PageTone | null>(null);
  useEffect(() => {
    const f = frame.current;
    if (!on || !f) return;
    let raf = 0, detach = () => {};
    const update = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        try {
          const next = read(f);
          setTone((was) => (same(was, next) ? was : next));
        } catch {}
      });
    };
    const attach = () => {
      detach();
      try {
        const win = f.contentWindow, doc = f.contentDocument;
        if (!win || !doc?.documentElement) return;
        const mo = new MutationObserver(update);
        // The theme class or attribute on <html> or <body>, a new <body>, and head changes (theme-color, styles).
        mo.observe(doc.documentElement, { attributes: true, childList: true });
        if (doc.body) mo.observe(doc.body, { attributes: true, childList: true });
        if (doc.head) mo.observe(doc.head, { childList: true, subtree: true, attributes: true });
        const scheme = win.matchMedia("(prefers-color-scheme: dark)");
        scheme.addEventListener("change", update);
        win.addEventListener("scroll", update, { passive: true, capture: true });
        win.addEventListener("resize", update);
        detach = () => {
          mo.disconnect();
          scheme.removeEventListener("change", update);
          win.removeEventListener("scroll", update, { capture: true });
          win.removeEventListener("resize", update);
        };
      } catch {}
      update();
    };
    attach();
    f.addEventListener("load", attach);
    return () => {
      f.removeEventListener("load", attach);
      detach();
      cancelAnimationFrame(raf);
    };
  }, [frame, on]);
  return on ? tone : null;
}
