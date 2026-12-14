"use client";
// The hero subhead's last words: each stack a project can be (platforms.ts), one at a time, with
// its logo. Between two, the words come apart into points and gather into the next, like the
// page's point scenes. At rest the real text shows, crisp; a small 2D canvas draws the points
// only while they move (under a second), so nothing runs between changes.
//
// Every name sits in the same grid cell, so the slot keeps the widest one's width and the line
// never reflows. It pauses while the tab is hidden; reduced motion keeps the first and never
// turns. Screen readers get the whole list as text instead.
import { useEffect, useRef, useState } from "react";
import { PLATFORMS } from "./platforms";

const EVERY_MS = 2600;
const MORPH_MS = 1100;

type Pt = [number, number];

/**
 * The points (device px, relative to the slot) where one stack's logo and name are, measured from
 * the item as the page lays it out, so the points land exactly where the real text fades in.
 */
function sample(slot: DOMRect, item: HTMLElement, w: number, h: number, dpr: number, icon: string): Pt[] {
  const svg = item.querySelector("svg"), text = [...item.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  if (!svg || !text) return [];
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  g.scale(dpr, dpr);
  g.fillStyle = "#fff";
  const ir = svg.getBoundingClientRect();
  g.save(); g.translate(ir.left - slot.left, ir.top - slot.top); g.scale(ir.width / 24, ir.height / 24); g.fill(new Path2D(icon)); g.restore();
  const range = document.createRange(); range.selectNodeContents(text);
  const tr = range.getBoundingClientRect(), cs = getComputedStyle(item);
  g.font = cs.font; g.textBaseline = "alphabetic";
  const label = text.textContent ?? "", m = g.measureText(label);
  // The line box puts the font's ascent at the top of the text's rect (half the leading aside).
  const lead = (tr.height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2;
  g.fillText(label, tr.left - slot.left, tr.top - slot.top + lead + m.fontBoundingBoxAscent);
  const { data } = g.getImageData(0, 0, c.width, c.height);
  const pts: Pt[] = [];
  const step = Math.max(1, Math.round(dpr * 0.75));
  for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) if (data[(y * c.width + x) * 4 + 3]! > 120) pts.push([x, y]);
  return pts;
}

export function StackTicker() {
  const [i, setI] = useState(0);
  const [moving, setMoving] = useState(false);
  const slot = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let shapes: Pt[][] | null = null, raf = 0, cur = 0, dead = false;
    const dpr = Math.min(2, devicePixelRatio || 1);

    const build = () => {
      const el = slot.current, cv = canvas.current;
      if (!el || !cv) return;
      const r = el.getBoundingClientRect();
      cv.width = Math.ceil(r.width * dpr); cv.height = Math.ceil(r.height * dpr);
      cv.style.width = `${r.width}px`; cv.style.height = `${r.height}px`;
      const items = [...el.querySelectorAll<HTMLElement>(".st-item")];
      shapes = PLATFORMS.map((p, k) => (items[k] ? sample(r, items[k], r.width, r.height, dpr, p.icon.path) : []));
    };

    // From one shape to the next: points keep their left-to-right order (so paths don't cross),
    // set off in a sweep from the left, lift a little mid-way, and fade in over the old words
    // and out under the new ones, which the DOM crossfades at the same moments.
    const morph = (from: Pt[], to: Pt[], landed: () => void, done: () => void) => {
      const cv = canvas.current, g = cv?.getContext("2d");
      if (!cv || !g || !from.length || !to.length) { landed(); done(); return; }
      const byX = (a: Pt, b: Pt) => a[0] - b[0] || a[1] - b[1];
      const A = [...from].sort(byX), B = [...to].sort(byX);
      const n = Math.max(A.length, B.length), w = cv.width || 1;
      const parts = Array.from({ length: n }, (_, k) => {
        const a = A[Math.floor((k / n) * A.length)]!, b = B[Math.floor((k / n) * B.length)]!;
        const r = Math.random();
        return { a, b, d: (a[0] / w) * 0.3 + r * 0.06, sy: (r - 0.5) * 9 * dpr };
      });
      const t0 = performance.now(), px = Math.max(1, dpr * 0.85);
      let said = false;
      const frame = (now: number) => {
        if (dead) return;
        const t = Math.min(1, (now - t0) / MORPH_MS);
        const fade = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.16);
        g.clearRect(0, 0, cv.width, cv.height);
        g.fillStyle = "#fff";
        g.globalAlpha = 0.9 * fade;
        for (const p of parts) {
          const u = Math.min(1, Math.max(0, (t - p.d) / 0.64));
          const e = u * u * (3 - 2 * u);
          g.fillRect(p.a[0] + (p.b[0] - p.a[0]) * e, p.a[1] + (p.b[1] - p.a[1]) * e + p.sy * Math.sin(Math.PI * e), px, px);
        }
        if (!said && t >= 0.84) { said = true; landed(); }
        if (t < 1) raf = requestAnimationFrame(frame);
        else { g.clearRect(0, 0, cv.width, cv.height); done(); }
      };
      raf = requestAnimationFrame(frame);
    };

    const turn = () => {
      if (document.visibilityState !== "visible" || !shapes) return;
      const next = (cur + 1) % PLATFORMS.length;
      setMoving(true);
      // The new words fade in as the points settle under them; the canvas finishes fading after.
      morph(shapes[cur]!, shapes[next]!, () => { cur = next; setI(next); setMoving(false); }, () => {});
    };

    let id = 0;
    void document.fonts.ready.then(() => {
      if (dead) return;
      build();
      id = window.setInterval(turn, EVERY_MS);
    });
    const onResize = () => build();
    addEventListener("resize", onResize);
    return () => { dead = true; clearInterval(id); cancelAnimationFrame(raf); removeEventListener("resize", onResize); };
  }, []);

  const names = PLATFORMS.map((p) => p.name);
  return (
    <>
      <span className="st-sr">{`${names.slice(0, -1).join(", ")} or ${names.at(-1)}.`}</span>
      <span ref={slot} className="st" aria-hidden="true" data-moving={moving ? "" : undefined}>
        {PLATFORMS.map((p, n) => (
          <span key={p.slug} className="st-item" data-on={n === i ? "" : undefined}>
            <svg viewBox="0 0 24 24" fill="currentColor"><path d={p.icon.path} /></svg>
            {p.name}.
          </span>
        ))}
        <canvas ref={canvas} className="st-pts" />
      </span>
    </>
  );
}

export const STACK_TICKER_CSS = `
.st { position: relative; display: inline-grid; vertical-align: bottom; text-align: left; }
.st-item { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: .3em; white-space: nowrap; opacity: 0; transition: opacity .18s ease; }
.st-item[data-on] { opacity: 1; }
.st[data-moving] .st-item { opacity: 0; }
.st-item svg { width: .9em; height: .9em; flex: none; }
.st-pts { position: absolute; left: 0; top: 0; pointer-events: none; }
.st-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;
