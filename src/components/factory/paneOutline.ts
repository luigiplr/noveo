// The shape of the page in the preview, for the pane scene's reveal (paneField.ts "reveal"):
// its visible boxes (anything with a background, a border, a shadow, or that is a control or
// media) and its lines of text, in the pane's CSS pixels: the page's viewport coordinates,
// moved by where the iframe sits in the pane (a Tablet or Phone preview is centred). Same-origin in every lane; null when the page
// can't be read or has nothing on it.
import type { Outline } from "./paneField";
import { frameScale } from "@/ui/previewDevice";

const MAX_BOXES = 180, MAX_LINES = 360, MAX_ELEMENTS = 2500;
const MEDIA = new Set(["img", "svg", "canvas", "video", "input", "textarea", "select", "button", "hr", "progress", "meter"]);

/** r, g, b, a of a CSS color, or null when it is transparent or unreadable. */
function rgba(c: string): [number, number, number, number] | null {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const [r = 0, g = 0, b = 0, a = 1] = m[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  return a > 0.04 ? [r, g, b, a] : null;
}
const saturated = (c: [number, number, number, number] | null) => !!c && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) > 55;

export function outlineOf(frame: HTMLIFrameElement | null): Outline | null {
  let doc: Document | null | undefined;
  try { doc = frame?.contentDocument; } catch { return null; }
  const view = doc?.defaultView;
  if (!doc?.body || !view) return null;
  const W = view.innerWidth, H = view.innerHeight;
  const onScreen = (r: DOMRect) => r.width >= 4 && r.height >= 4 && r.bottom > 0 && r.right > 0 && r.top < H && r.left < W;

  const boxes: Outline["boxes"] = [];
  const els = doc.body.getElementsByTagName("*");
  for (let i = 0; i < els.length && i < MAX_ELEMENTS && boxes.length < MAX_BOXES; i++) {
    const el = els[i]!;
    const r = el.getBoundingClientRect();
    if (!onScreen(r) || (r.width > W * 0.96 && r.height > H * 0.9)) continue; // the page's own ground
    const s = view.getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "contents" || Number(s.opacity) < 0.1) continue;
    const tag = el.tagName.toLowerCase();
    const bg = rgba(s.backgroundColor);
    const border = parseFloat(s.borderTopWidth) > 0 && rgba(s.borderTopColor) ? true : parseFloat(s.borderBottomWidth) > 0 && !!rgba(s.borderBottomColor);
    const drawn = MEDIA.has(tag) || !!bg || border || s.boxShadow !== "none" || s.backgroundImage !== "none";
    if (!drawn) continue;
    // A thin rule (an underline, a divider) is a line, not a box.
    const box = { x: r.left, y: r.top, w: r.width, h: r.height, r: Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.width / 2, r.height / 2), accent: saturated(bg) || tag === "button" };
    if (boxes.some((b) => Math.abs(b.x - box.x) < 3 && Math.abs(b.y - box.y) < 3 && Math.abs(b.w - box.w) < 4 && Math.abs(b.h - box.h) < 4)) continue;
    boxes.push(box);
  }

  const lines: Outline["lines"] = [];
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let n = walk.nextNode(); n && lines.length < MAX_LINES; n = walk.nextNode()) {
    if (!n.textContent?.trim()) continue;
    const parent = n.parentElement;
    if (!parent || /^(script|style|noscript|template)$/i.test(parent.tagName)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 3 || r.height < 3 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
      lines.push({ x0: r.left, x1: r.right, y: r.top + r.height / 2, h: r.height * 0.62 });
      if (lines.length >= MAX_LINES) break;
    }
  }
  if (!boxes.length && !lines.length) return null;
  // A Tablet or Phone frame sits centred in the pane, and can be scaled down: to pane pixels.
  const f = frame!.getBoundingClientRect(), p = frame!.parentElement?.getBoundingClientRect(), s = frameScale(frame!);
  const dx = p ? f.left - p.left + frame!.clientLeft * s : 0, dy = p ? f.top - p.top + frame!.clientTop * s : 0;
  if (dx || dy || s !== 1) {
    for (const b of boxes) { b.x = b.x * s + dx; b.y = b.y * s + dy; b.w *= s; b.h *= s; b.r *= s; }
    for (const l of lines) { l.x0 = l.x0 * s + dx; l.x1 = l.x1 * s + dx; l.y = l.y * s + dy; l.h *= s; }
  }
  return { boxes, lines };
}
