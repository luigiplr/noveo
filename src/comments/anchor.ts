// Pins on the page: the selector a pin is kept by, finding its element again after the page
// changed (a rebuild, the agent's edit, another route and back), and where the pin lands in the
// preview pane. Written over the few DOM members it needs, so scripts/comments.test.mjs can run
// it on plain objects.
import type { Anchor } from "./model";

/** The DOM members used here (the page is another realm, so no instanceof checks). */
export type El = {
  tagName: string;
  id: string;
  textContent: string | null;
  parentElement: El | null;
  previousElementSibling: El | null;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
};
export type Doc = { querySelector(s: string): El | null; querySelectorAll(s: string): ArrayLike<El> };

export const normText = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ").trim().slice(0, 120);

/** Ids React or a library made up (useId's ":r1:" and "«r1»", radix-…, headlessui-…) change between renders: not kept. */
const UNSTABLE_ID = /^[:«]|[:»]$|^radix-|^headlessui-|^react-aria|\d{4,}|^[a-f0-9-]{16,}$/i;
const cssEscape = (s: string) => s.replace(/([^\w-])/g, "\\$1");

/** body > main:nth-of-type(1) > … from the body down to the element, or from the nearest stable id. */
export function selectorOf(el: El): string {
  const parts: string[] = [];
  for (let e: El | null = el; e && e.tagName !== "BODY" && e.tagName !== "HTML"; e = e.parentElement) {
    const tag = e.tagName.toLowerCase();
    if (e.id && !UNSTABLE_ID.test(e.id)) { parts.unshift(`${tag}#${cssEscape(e.id)}`); return parts.join(" > "); }
    let n = 1;
    for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) n++;
    parts.unshift(`${tag}:nth-of-type(${n})`);
  }
  return ["body", ...parts].join(" > ");
}

/** How alike two selectors are: the steps they share from the top. */
function sharedSteps(a: string, b: string): number {
  const x = a.split(" > "), y = b.split(" > ");
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

/**
 * The element a pin belongs to now, or null (detached). Its selector first, while it still
 * names an element of the same tag; failing that, an element of that tag with the same text,
 * the one whose place in the page is closest to where it was.
 */
export function findElement(doc: Doc, a: Pick<Anchor, "selector" | "tag" | "text">): El | null {
  let bySelector: El | null = null;
  try { bySelector = a.selector ? doc.querySelector(a.selector) : null; } catch { bySelector = null; }
  const sameTag = bySelector && bySelector.tagName.toLowerCase() === a.tag ? bySelector : null;
  if (sameTag && (!a.text || normText(sameTag.textContent) === a.text)) return sameTag;
  if (a.text && /^[a-z][a-z0-9-]*$/.test(a.tag)) {
    let best: El | null = null, bestScore = -1;
    const all = doc.querySelectorAll(a.tag);
    for (let i = 0; i < all.length; i++) {
      const c = all[i];
      if (normText(c.textContent) !== a.text) continue;
      const score = sharedSteps(selectorOf(c), a.selector);
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best) return best;
  }
  // The text changed (the agent fixed the copy), the element is still where it was: still it.
  return sameTag;
}

/** The spot clicked inside an element's box, as fractions of it. */
export function offsetIn(r: { left: number; top: number; width: number; height: number }, x: number, y: number) {
  const f = (v: number, start: number, size: number) => (size > 0 ? Math.min(1, Math.max(0, (v - start) / size)) : 0.5);
  return { ox: +f(x, r.left, r.width).toFixed(4), oy: +f(y, r.top, r.height).toFixed(4) };
}

export type FrameBox = {
  /** The frame's drawn box, relative to the pane, and its scale (a device view scales it down). */
  left: number; top: number; scale: number;
  /** The page's viewport, in its own CSS pixels. */
  width: number; height: number;
};

/**
 * Where a pin goes in the pane, from its element's box (in the page's pixels) and its offset.
 * `inView` is false while it is scrolled out of the page's viewport (the pin hides, not detached).
 */
export function placePin(frame: FrameBox, r: { left: number; top: number; width: number; height: number }, ox: number, oy: number) {
  const x = r.left + ox * r.width, y = r.top + oy * r.height;
  const inView = r.width > 0 && r.height > 0 && x >= 0 && y >= 0 && x <= frame.width && y <= frame.height;
  return { x: frame.left + x * frame.scale, y: frame.top + y * frame.scale, inView };
}

/** The page's route from its address: the preview's lane prefix comes off. */
export const routeOf = (pathname: string) => pathname.replace(/^\/(preview|instant)(?=\/|$)/, "") || "/";
