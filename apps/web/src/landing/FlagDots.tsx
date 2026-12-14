"use client";
// The footer's Canadian flag, in points: the flag is drawn once off screen and sampled on a grid,
// and each point waves on a 2D canvas, pinned at the hoist like cloth on a pole. The points
// gather into the flag the first time it scrolls into view. A few hundred dots on a canvas this
// small need no WebGL (the landing's scenes keep theirs) and no library: there is none for a dot
// flag, and the whole thing is this file.
//
// It pauses off screen and in a hidden tab, caps DPR at 2, and holds still for reduced motion.
import { useEffect, useRef } from "react";

/** The maple leaf, in a 24-unit box (the same leaf the footer used as an icon). */
const LEAF = "M12 2 10.4 5.6 8.7 4.8l.4 4.6-2.6-2.2-.6 1.8-2.6-.4.9 2.7-1.6.8 4.3 3.5-.7 1.9 4-.7v4.6h1.6v-4.6l4 .7-.7-1.9 4.3-3.5-1.6-.8.9-2.7-2.6.4-.6-1.8-2.6 2.2.4-4.6-1.7.8Z";
const RED = [226, 52, 40] as const;
const WHITE = [214, 218, 224] as const;

/** CSS size of the flag (2:1), and the grid its points are jittered from. */
const W = 72, H = 36, COLS = 60, ROWS = 30;

type Dot = { x: number; y: number; red: boolean; sx: number; sy: number; r: number; tw: number };

function sample(): Dot[] {
  // The leaf is tested at each point against its exact outline, not a bitmap, so it stays crisp.
  const g = document.createElement("canvas").getContext("2d")!;
  const leaf = new Path2D(LEAF);
  // It fills most of the white square, a touch low like the real one.
  const k = (H * 0.9) / 24, lx = W / 2 - 12 * k, ly = H * 0.02;
  const dots: Dot[] = [];
  for (let r = 0; r < ROWS; r++) for (let q = 0; q < COLS; q++) {
    // Jittered within its cell: an even spread that doesn't read as a mesh.
    const x = ((q + 0.5 + (Math.random() - 0.5) * 0.8) / COLS) * W;
    const y = ((r + 0.5 + (Math.random() - 0.5) * 0.8) / ROWS) * H;
    const red = x < W / 4 || x > (W * 3) / 4 || g.isPointInPath(leaf, (x - lx) / k, (y - ly) / k);
    // Each point starts scattered around the flag, and gathers in.
    const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 30;
    dots.push({ x, y, red, sx: x + Math.cos(a) * d, sy: y + Math.sin(a) * d * 0.5, r: 0.42 + Math.random() * 0.22, tw: Math.random() * Math.PI * 2 });
  }
  return dots;
}

export function FlagDots({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const g = cv.getContext("2d");
    if (!g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(2, devicePixelRatio || 1);
    // Room around the flag for the wave and the gathering points.
    const PAD = 6;
    cv.width = (W + PAD * 2) * dpr; cv.height = (H + PAD * 2) * dpr;
    const dots = sample();
    let raf = 0, seen = false, shown = false, t0 = 0;

    const draw = (t: number) => {
      g.setTransform(dpr, 0, 0, dpr, PAD * dpr, PAD * dpr);
      g.clearRect(-PAD, -PAD, W + PAD * 2, H + PAD * 2);
      const gather = still ? 1 : Math.min(1, (t - t0) / 1600);
      const ease = 1 - Math.pow(1 - gather, 3);
      const time = t / 1000;
      for (const d of dots) {
        // One long, soft wave that grows away from the hoist; its slope shades the folds.
        const reach = Math.pow(d.x / W, 1.2);
        const phase = d.x * 0.09 + d.y * 0.04 - time * 1.9;
        const wy = still ? 0 : Math.sin(phase) * 1.8 * reach;
        const wx = still ? 0 : Math.cos(phase) * 0.5 * reach;
        const shade = still ? 1 : 0.86 + 0.2 * Math.cos(phase) * reach;
        // A faint shimmer, each point on its own beat.
        const glint = still ? 1 : 0.88 + 0.12 * Math.sin(time * 2.2 + d.tw);
        const x = d.sx + (d.x + wx - d.sx) * ease, y = d.sy + (d.y + wy - d.sy) * ease;
        const [r, gr, b] = d.red ? RED : WHITE;
        const alpha = (d.red ? 0.95 : 0.72) * glint * (0.25 + 0.75 * ease);
        g.fillStyle = `rgba(${Math.round(r * shade)},${Math.round(gr * shade)},${Math.round(b * shade)},${alpha.toFixed(3)})`;
        g.beginPath();
        g.arc(x, y, d.r, 0, Math.PI * 2);
        g.fill();
      }
    };
    const loop = (t: number) => { draw(t); raf = requestAnimationFrame(loop); };
    const run = () => {
      cancelAnimationFrame(raf);
      if (!shown || document.hidden) return;
      if (still) { draw(0); return; }
      raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([e]) => {
      shown = e!.isIntersecting;
      if (shown && !seen) { seen = true; t0 = performance.now(); }
      run();
    });
    io.observe(cv);
    document.addEventListener("visibilitychange", run);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", run); cancelAnimationFrame(raf); };
  }, []);
  return <canvas ref={ref} className={className} role="img" aria-label="Canadian flag" style={{ width: W + 12, height: H + 12, margin: -6 }} />;
}
