// Points for the pane field's pictures (paneField.ts), laid out on the CPU: over a text's ink in
// the UI's font, along an SVG's strokes, evenly along lines and rounded boxes, and inside a
// stack's logo.
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import type { Box } from "./paneField";

/**
 * `n` points evenly over the ink of `text` in the UI's font, rasterised by the browser: at a scale
 * that gives about one ink pixel per point, so the points sit on a fine even grid (solid stems,
 * clean edges), in CSS px.
 */
export function textPoints(text: string, at: { x: number; y: number; px: number; align: "center" | "left" }, n: number, rand: () => number, weight = 500, family = `"Geist Variable", ui-sans-serif, system-ui, sans-serif`) {
  const raster = (S: number) => {
    const px = Math.max(8, at.px) * S;
    const cv = document.createElement("canvas");
    const ctx = cv.getContext("2d", { willReadFrequently: true })!;
    const font = `${weight} ${px}px ${family}`;
    const setup = () => { ctx.font = font; ctx.letterSpacing = `${(-0.02 * px).toFixed(2)}px`; };
    setup();
    cv.width = Math.ceil(ctx.measureText(text).width + 4 * S); cv.height = Math.ceil(px * 1.5);
    const w = cv.width, h = cv.height; // whole pixels: the row stride getImageData uses
    setup();
    ctx.textBaseline = "middle";
    ctx.fillText(text, 2 * S, h / 2);
    const data = ctx.getImageData(0, 0, w, h).data;
    const ink: number[] = [];
    for (let i = 3; i < data.length; i += 4) if (data[i]! >= 110) ink.push((i - 3) / 4);
    return { ink, w, h };
  };
  const first = raster(1);
  if (!first.ink.length) return [];
  const S = Math.min(5, Math.max(1, Math.sqrt(n / first.ink.length)));
  const { ink, w, h } = raster(S);
  // Every ink pixel once, at its centre; a random few left out (or doubled) to make up `n`.
  for (let i = ink.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ink[i], ink[j]] = [ink[j]!, ink[i]!]; }
  const left = at.align === "center" ? at.x - w / S / 2 : at.x - 2;
  const top = at.y - h / S / 2;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p = ink[k % ink.length]!;
    const extra = k >= ink.length ? 0.35 : 0;
    out.push([left + ((p % w) + 0.5 + (rand() - 0.5) * extra) / S, top + (Math.floor(p / w) + 0.5 + (rand() - 0.5) * extra) / S]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Points along an SVG's strokes (three's SVGLoader; Path.getSpacedPoints), shared out by length, in SVG units: [x, y, accent]. */
const strokeCache = new Map<string, [number, number, number][]>();
export function strokePoints(svg: string, n: number, rand: () => number, jitter = 1) {
  const key = `${n}:${jitter}:${svg}`;
  const hit = strokeCache.get(key);
  if (hit) return hit;
  const strokes = new SVGLoader().parse(svg).paths.flatMap((p) => {
    const node = p.userData?.node as Element;
    const width = Number(node.getAttribute("stroke-width") ?? 2.5);
    const accent = node.hasAttribute("data-accent") ? 1 : 0;
    return p.subPaths.map((path) => ({ path, width, accent, len: path.getLength() * (1 + width / 8) }));
  });
  const total = strokes.reduce((a, s) => a + s.len, 0);
  const out: [number, number, number][] = [];
  for (const s of strokes) {
    const k = Math.max(2, Math.round((s.len / total) * n));
    for (const v of s.path.getSpacedPoints(k - 1)) out.push([v.x + (rand() - 0.5) * 0.6 * jitter, v.y + (rand() - 0.5) * s.width * 0.8 * jitter, s.accent]);
  }
  strokeCache.set(key, out);
  return out;
}

export type Path = { pts: [number, number][]; accent: number; closed?: boolean; inner?: boolean };
/**
 * Points at one even spacing along polylines, no jitter: a line's ends included (an `inner` one's
 * left out, where it meets another line), a closed one's start only once. About `n` in all: [x, y, accent].
 */
export function evenPaths(paths: Path[], n: number): [number, number, number][] {
  const lens = paths.map((p) => p.pts.slice(1).reduce((a, q, i) => { const o = p.pts[i]!; return a + Math.hypot(q[0] - o[0], q[1] - o[1]); }, 0));
  const total = lens.reduce((a, l) => a + l, 0);
  if (!total || n < 1) return [];
  const step = total / n;
  const out: [number, number, number][] = [];
  paths.forEach((p, k) => {
    const len = lens[k]!, m = Math.max(1, Math.round(len / step));
    const from = p.inner ? 1 : 0, to = p.closed || p.inner ? m - 1 : m;
    // seg stays below pts.length - 1, so both ends exist (every path has two points or more).
    const segAt = (s: number) => { const u = p.pts[s]!, v = p.pts[s + 1]!; return Math.hypot(v[0] - u[0], v[1] - u[1]); };
    let seg = 0, segStart = 0;
    for (let i = from; i <= to; i++) {
      const d = (i / m) * len;
      let segLen = segAt(seg);
      while (d > segStart + segLen && seg < p.pts.length - 2) { segStart += segLen; seg++; segLen = segAt(seg); }
      const f = segLen ? Math.min(1, (d - segStart) / segLen) : 0, a = p.pts[seg]!, b = p.pts[seg + 1]!;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, p.accent]);
    }
  });
  return out;
}

/** A rounded box's edge as a closed polyline (each corner a quarter circle in 6 steps). */
export function roundedPath(b: Box & { r: number }): [number, number][] {
  const r = Math.max(0, Math.min(b.r, b.w / 2, b.h / 2));
  const out: [number, number][] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  };
  corner(b.x + b.w - r, b.y + r, -Math.PI / 2);
  corner(b.x + b.w - r, b.y + b.h - r, 0);
  corner(b.x + r, b.y + b.h - r, Math.PI / 2);
  corner(b.x + r, b.y + r, Math.PI);
  out.push(out[0]!);
  return out;
}

/** `n` points spread evenly by length over closed polylines, each with its accent: [x, y, accent]. */
export function alongPaths(paths: { pts: [number, number][]; accent: number }[], n: number, rand: () => number, jitter = 1): [number, number, number][] {
  const lens = paths.map((p) => p.pts.slice(1).reduce((a, q, i) => { const o = p.pts[i]!; return a + Math.hypot(q[0] - o[0], q[1] - o[1]); }, 0));
  const total = lens.reduce((a, l) => a + l, 0);
  if (!total) return [];
  const out: [number, number, number][] = [];
  paths.forEach((p, k) => {
    const len = lens[k]!;
    const m = Math.max(4, Math.round((len / total) * n));
    const step = len / m;
    const into = rand() * step;
    let seg = 0, segLen = 0;
    for (let i = 0; i < m; i++) {
      let d = into + i * step;
      for (seg = 0; seg < p.pts.length - 1; seg++) {
        const u = p.pts[seg]!, v = p.pts[seg + 1]!;
        segLen = Math.hypot(v[0] - u[0], v[1] - u[1]);
        if (d <= segLen) break;
        d -= segLen;
      }
      const a = p.pts[Math.min(seg, p.pts.length - 2)]!, b = p.pts[Math.min(seg + 1, p.pts.length - 1)]!;
      const f = segLen ? Math.min(1, d / segLen) : 0;
      out.push([a[0] + (b[0] - a[0]) * f + (rand() - 0.5) * 0.8 * jitter, a[1] + (b[1] - a[1]) * f + (rand() - 0.5) * 0.8 * jitter, p.accent]);
    }
  });
  return out;
}

/** `n` points inside a 24-unit SVG path (a stack's logo), centred, in units of its size, y down. */
export function logoPoints(path: string, n: number, rand: () => number): Float32Array {
  const G = 160;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = G;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(G / 24, G / 24);
  ctx.fill(new Path2D(path));
  const data = ctx.getImageData(0, 0, G, G).data;
  const inside: number[] = [];
  for (let i = 0; i < G * G; i++) if (data[i * 4 + 3]! > 128) inside.push(i);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const at = inside.length ? inside[Math.floor(rand() * inside.length)]! : 0;
    out[i * 2] = ((at % G) + rand()) / G - 0.5;
    out[i * 2 + 1] = (Math.floor(at / G) + rand()) / G - 0.5;
  }
  return out;
}
