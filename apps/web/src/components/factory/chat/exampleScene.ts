// The example cards' sketches as moving points (ExampleCards): every card's dotted strokes
// (exampleSketches.ts) sampled along their length, and moved on a loop so each app acts itself
// out. One THREE.Points draw for the whole row, on one canvas over the cards, through the Chat's
// one WebGL context (chatGl.ts, shared with the mark above); points are placed on the CPU each
// frame, a few hundred of them. Loaded with three when the cards show, paused while they're off
// screen or the tab is hidden, disposed when they go.
import { BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial } from "three";
import { borrowChatGl } from "./chatGl";
import type { Anim, Example } from "./exampleSketches";

export type ExampleScene = {
  /** CSS colours: the quiet strokes, and the accent. */
  setColors(c: { muted: string; accent: string }): void;
  /** Which card the pointer is over (it plays at full speed, a little brighter), or null. */
  setHover(i: number | null): void;
  dispose(): void;
};

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
uniform float uDpr;
varying vec4 vColor;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr;
  vColor = aColor;
}`;

const FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - smoothstep(0.25, 0.5, d)));
}`;

/** How fast a card's loop runs at rest (barely moving) and while hovered. */
const REST_SPEED = 0.06, PLAY_SPEED = 1.3;

/** The sketches' box (exampleSketches.ts), and how far apart points sit along a stroke. */
const BOX_W = 160, BOX_H = 84, STEP = 3.6;

type Pt = { x: number; y: number; u: number; shape: number; card: number; seed: number };
type ShapeInfo = { anim?: Anim; accent: boolean; width: number; cx: number; cy: number; card: number };

/** A CSS colour as sRGB 0..1 (the shader writes it to the canvas as it is). */
function rgb(css: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const px = c.getImageData(0, 0, 1, 1).data;
  return [px[0]! / 255, px[1]! / 255, px[2]! / 255];
}

/** Points every STEP along each shape's path, through a hidden SVG (getPointAtLength). */
function sample(examples: Example[]): { pts: Pt[]; shapes: ShapeInfo[] } {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("style", "position:absolute;width:0;height:0;visibility:hidden");
  document.body.appendChild(svg);
  const pts: Pt[] = [], shapes: ShapeInfo[] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  try {
    examples.forEach((ex, card) => {
      for (const s of ex.shapes) {
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", s.d);
        svg.appendChild(path);
        const len = path.getTotalLength();
        const box = path.getBBox();
        const shape = shapes.length;
        shapes.push({ anim: s.anim, accent: !!s.accent, width: s.width ?? 1.4, cx: box.x + box.width / 2, cy: box.y + box.height / 2, card });
        const n = Math.max(2, Math.round(len / STEP));
        for (let i = 0; i < n; i++) {
          const at = path.getPointAtLength((i / n) * len);
          pts.push({ x: at.x, y: at.y, u: i / n, shape, card, seed: rand() });
        }
        path.remove();
      }
    });
  } finally {
    svg.remove();
  }
  return { pts, shapes };
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const frac = (x: number) => x - Math.floor(x);

type Pose = { dx: number; dy: number; rot: number; alpha: number; upTo: number; size: number };

/** Where a shape is at card time `t`: its offset, turn and opacity, and how much of its length shows. Written into `out`, reused each frame. */
function pose(a: Anim | undefined, t: number, out: Pose): Pose {
  out.dx = 0; out.dy = 0; out.rot = 0; out.alpha = 1; out.upTo = 1; out.size = 1;
  if (!a) return out;
  switch (a.kind) {
    case "sweep": {
      const p = frac(t / a.period - (a.delay ?? 0));
      out.upTo = p < 0.6 ? ease(p / 0.6) : 1;
      out.alpha = p < 0.85 ? 1 : 1 - ease((p - 0.85) / 0.15);
      break;
    }
    case "slide": {
      const s = Math.sin((t / a.period) * Math.PI * 2);
      out.dx = a.dx * s;
      out.dy = a.dy * s;
      break;
    }
    case "hops": {
      const n = a.steps.length, p = frac(t / a.period) * n, i = Math.floor(p) % n;
      const e = ease((p - Math.floor(p)) / 0.45);
      const [x0, y0] = a.steps[i]!, [x1, y1] = a.steps[(i + 1) % n]!;
      out.dx = x0 + (x1 - x0) * e;
      out.dy = y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * 5; // lifted while it moves
      out.size = 1 + 0.25 * Math.sin(Math.PI * e);
      break;
    }
    case "swipe": {
      const p = frac(t / a.period);
      if (p > 0.55 && p <= 0.8) {
        const e = ease((p - 0.55) / 0.25);
        out.dx = a.dx * e * 1.3;
        out.dy = -6 * e;
        out.rot = 0.35 * e;
        out.alpha = 1 - e;
      } else if (p > 0.8) {
        const g = ease((p - 0.8) / 0.2);
        out.dx = -8 * (1 - g);
        out.dy = 4 * (1 - g);
        out.alpha = g;
      }
      break;
    }
    case "appear": {
      const p = frac(t / a.period - a.delay);
      out.alpha = ease(p / 0.05) * (1 - ease((p - a.hold + 0.05) / 0.05));
      out.size = 1 + 0.6 * (1 - ease(p / 0.12));
      break;
    }
    case "pulse": {
      const s = 0.5 + 0.5 * Math.sin((t / a.period) * Math.PI * 2);
      out.alpha = 0.55 + 0.45 * s;
      out.size = 1 + 0.2 * s;
      break;
    }
  }
  return out;
}

/**
 * `container` holds the cards; `slots` are the cards' sketch areas, in order. The canvas goes
 * over the container, and each card's points are drawn into its slot's box (fitted like the SVG).
 */
export function createExampleScene(container: HTMLElement, slots: HTMLElement[], examples: Example[], opts: { onLost?: () => void } = {}): ExampleScene {
  const gl = borrowChatGl(opts.onLost);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) { gl.release(); throw new Error("no 2D canvas"); }
  canvas.width = canvas.height = 0; // sized by measure(); nothing is drawn until then
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  container.appendChild(canvas);
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const { pts, shapes } = sample(examples);
  const n = pts.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n);
  const geometry = new BufferGeometry();
  const aPos = new BufferAttribute(pos, 3), aCol = new BufferAttribute(col, 4), aSize = new BufferAttribute(size, 1);
  geometry.setAttribute("position", aPos);
  geometry.setAttribute("aColor", aCol);
  geometry.setAttribute("aSize", aSize);
  const uniforms = { uDpr: { value: 1 } };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let muted: [number, number, number] = [0.5, 0.5, 0.5], accent: [number, number, number] = [0.3, 0.45, 1];
  // Each card's own clock, and how fast it runs: at rest it all but stops (a faint drift from
  // wherever it was), hovered it plays properly, easing between the two so nothing jumps.
  // Clocks start mid-loop, so the first frame already shows each app at work.
  const clock = examples.map(() => 2.8), speed = examples.map(() => REST_SPEED), glow = examples.map(() => 0);
  let hover: number | null = null;

  // Each slot's box in the container's pixels: offset and scale of the 160×84 sketch, fitted.
  let boxes: { x: number; y: number; k: number }[] = [];
  let w = 0, h = 0;
  const measure = () => {
    const c = container.getBoundingClientRect();
    w = c.width; h = c.height;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.floor(w * dpr), ch = Math.floor(h * dpr);
    // Setting a size clears the canvas even when it's the same: only on a real change.
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    uniforms.uDpr.value = dpr;
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    boxes = slots.map((s) => {
      const r = s.getBoundingClientRect();
      const k = Math.min(r.width / BOX_W, r.height / BOX_H);
      return { x: r.left - c.left + (r.width - BOX_W * k) / 2, y: r.top - c.top + (r.height - BOX_H * k) / 2, k };
    });
  };

  // One pose per shape, rewritten in place each frame rather than allocated.
  const poses: Pose[] = shapes.map(() => ({ dx: 0, dy: 0, rot: 0, alpha: 1, upTo: 1, size: 1 }));
  const place = (dt: number) => {
    for (let c = 0; c < examples.length; c++) {
      const on = hover === c ? 1 : 0;
      speed[c]! += ((on ? PLAY_SPEED : REST_SPEED) - speed[c]!) * (1 - Math.exp(-dt * (on ? 5 : 2.5)));
      glow[c]! += (on - glow[c]!) * (1 - Math.exp(-dt * 6));
      clock[c]! += dt * speed[c]!;
    }
    for (let i = 0; i < shapes.length; i++) pose(shapes[i]!.anim, clock[shapes[i]!.card]!, poses[i]!);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!, s = shapes[p.shape]!, q = poses[p.shape]!, b = boxes[p.card];
      if (!b) continue;
      let x = p.x - s.cx, y = p.y - s.cy;
      if (q.rot) { const cs = Math.cos(q.rot), sn = Math.sin(q.rot), rx = x * cs - y * sn; y = x * sn + y * cs; x = rx; }
      x += s.cx + q.dx; y += s.cy + q.dy;
      pos[i * 3] = b.x + x * b.k;
      pos[i * 3 + 1] = b.y + y * b.k;
      const g = glow[p.card]!;
      // The quiet strokes shimmer a little; the accent is what moves.
      const base = s.accent ? 0.85 + 0.15 * g : 0.5 + 0.06 * Math.sin(clock[p.card]! * 1.7 + p.seed * 40);
      const shown = p.u <= q.upTo ? 1 : 0;
      const rgbOf = s.accent ? accent : muted;
      col[i * 4] = rgbOf[0]; col[i * 4 + 1] = rgbOf[1]; col[i * 4 + 2] = rgbOf[2];
      col[i * 4 + 3] = base * q.alpha * shown * (0.8 + 0.2 * g);
      size[i] = (s.width + 0.2) * b.k * 1.35 * q.size;
    }
    aPos.needsUpdate = aCol.needsUpdate = aSize.needsUpdate = true;
  };

  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0, last = performance.now(), visible = false, alive = true;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // About 20 frames a second at rest, when hardly anything moves; up to 60 while a card is
    // hovered, and while one is still slowing down after the pointer left. Timed rather than
    // counted, so a 120 Hz screen doesn't draw twice as often (a little under, for vsync jitter).
    let resting = hover === null;
    for (let c = 0; resting && c < speed.length; c++) if (speed[c]! >= REST_SPEED * 1.5) resting = false;
    if (now - last < (resting ? 50 : 1000 / 60) - 1.5) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    place(dt);
    gl.draw(scene, camera, ctx);
  };
  const run = () => { if (alive && !raf && !still && visible && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const draw = () => { place(0); gl.draw(scene, camera, ctx); };
  const onVis = () => (document.visibilityState === "visible" ? run() : pause());
  document.addEventListener("visibilitychange", onVis);
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) run(); else pause(); });
  io.observe(container);
  const ro = new ResizeObserver(() => { measure(); if (!raf) draw(); });
  ro.observe(container);
  measure();
  draw();

  return {
    setColors(c) {
      muted = rgb(c.muted);
      accent = rgb(c.accent);
      if (!raf) draw();
    },
    setHover(i) { hover = i; },
    dispose() {
      alive = false;
      pause();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      geometry.dispose();
      material.dispose();
      gl.release();
      canvas.remove();
    },
  };
}
