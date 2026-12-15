// The full-width picture while Linux starts for a CLI harness (LinuxTakeover.tsx): a chip in
// points, its traces running out to every edge of the window. Pulses run in along the traces
// to the chip, more of them as the boot gets further, and the chip's cores light one by one
// with the steps done; when Linux is up every core is lit and the whole board glows once.
// One THREE.Points draw call, everything in the shader; a renderer of its own, made when the
// picture shows and let go when it goes (the panes under it are hidden, so their scenes rest).
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

// Units are the picture's height; x runs as wide as the widest screen needs, clipped at the sides.
const DIE = 0.13; // half the chip's side
const CY = 0.07; // the chip sits a little above the middle, the words under it
const REACH = 1.7; // traces run this far out sideways
const STEP = 0.0075;
const CORES = 4; // a CORES×CORES grid of cores

const TRACE = 0, DIE_EDGE = 1, CORE = 2, PIN = 3, FIELD = 4;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uProgress;  // 0..1, eased on the CPU
uniform float uDone;      // 0..1 once Linux is up
attribute vec4 aData;     // x, y, kind, seed (trace: how far in from the edge, 0..1; core: its order)
attribute float aPhase;   // trace: its own phase and when it wakes; else a random number
varying float vAlpha;
varying float vTint;
void main() {
  float kind = aData.z, seed = aData.w;
  vec3 pos = vec3(aData.xy, 0.0);
  float a = 0.2, s = 1.4; vTint = 0.0;
  if (kind < 0.5) {                     // a trace: a pulse runs in toward the chip
    float awake = step(aPhase, 0.3 + 0.7 * uProgress);
    float head = fract(uTime * (0.16 + 0.1 * fract(aPhase * 13.7)) + aPhase * 7.0);
    float d = head - seed;
    float lit = awake * step(0.0, d) * exp(-d * 14.0);
    a = 0.13 + 0.7 * lit + 0.35 * uDone; vTint = max(lit, uDone); s = 1.3 + lit * 0.9;
  } else if (kind < 1.5) {              // the chip's outline
    a = 0.55 + 0.35 * uDone; vTint = uDone; s = 1.6;
  } else if (kind < 2.5) {              // a core: lights once the boot passes it, flickers as it does
    float on = smoothstep(seed - 0.04, seed + 0.02, uProgress);
    float flick = 0.75 + 0.25 * sin(uTime * 9.0 + aPhase * 40.0);
    a = mix(0.1, 0.85 * flick, on); vTint = on; s = 1.5;
  } else if (kind < 3.5) {              // the pins
    a = 0.45; s = 1.5;
  } else {                              // dust that drifts
    pos.xy += vec2(sin(uTime * 0.2 + aPhase * 6.0), cos(uTime * 0.17 + aPhase * 4.0)) * 0.004;
    a = 0.08; s = 1.2;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(uColor, uAccent, vTint), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

type V = readonly [number, number];

function board(dark: boolean) {
  const rand = mulberry(0xb007);
  const data: number[] = [];
  const phase: number[] = [];
  const add = (x: number, y: number, kind: number, seed: number, ph = rand()) => { data.push(x, y, kind, seed); phase.push(ph); };
  // Even points along a polyline; `seedOf` gets how far along it each is (0..1).
  const walk = (pts: V[], kind: number, seedOf: (u: number) => number, ph?: number) => {
    const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]));
    const total = lens.reduce((a, b) => a + b, 0);
    let along = 0;
    lens.forEach((len, i) => {
      const [x0, y0] = pts[i]!, [x1, y1] = pts[i + 1]!;
      const n = Math.max(1, Math.round(len / STEP));
      for (let k = i ? 1 : 0; k <= n; k++) add(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, kind, seedOf((along + (len * k) / n) / total), ph);
      along += len;
    });
  };

  // The chip: a double outline, pins round it, and a grid of cores inside.
  for (const r of [DIE, DIE - 0.012]) walk([[-r, CY - r], [r, CY - r], [r, CY + r], [-r, CY + r], [-r, CY - r]], DIE_EDGE, () => 0);
  const PINS = 7, gap = (2 * DIE) / (PINS + 1);
  const pin = (i: number) => -DIE + gap * (i + 1);
  const cell = (2 * (DIE - 0.03)) / CORES;
  // Cores light in a spiral-ish order: the order is shuffled once, the same every time.
  const order = Array.from({ length: CORES * CORES }, (_, i) => i).sort(() => rand() - 0.5);
  for (let cx = 0; cx < CORES; cx++) for (let cy = 0; cy < CORES; cy++) {
    const x0 = -DIE + 0.03 + cx * cell, y0 = CY - DIE + 0.03 + cy * cell;
    const seed = (order[cx * CORES + cy]! + 0.5) / (CORES * CORES);
    for (let i = 1; i < 5; i++) for (let j = 1; j < 5; j++) add(x0 + (i * cell) / 5, y0 + (j * cell) / 5, CORE, seed);
  }

  // Traces: from each pin out a little, a 45° jog, then straight to the edge. Up and down from
  // the top and bottom pins, sideways from the side ones. Seeds count in from the edge (0) to the pin (1).
  const out = (from: V, dir: V, side: V, edge: (p: V) => V) => {
    const p1: V = [from[0] + dir[0] * (0.03 + rand() * 0.08), from[1] + dir[1] * (0.03 + rand() * 0.08)];
    const jog = (rand() - 0.5) * 0.3;
    const p2: V = [p1[0] + dir[0] * Math.abs(jog) + side[0] * jog, p1[1] + dir[1] * Math.abs(jog) + side[1] * jog];
    const pts: V[] = [edge(p2), p2, p1, from];
    walk(pts, TRACE, (u) => u, rand());
  };
  for (let i = 0; i < PINS; i++) {
    const x = pin(i), y = CY + pin(i);
    // pins
    for (const [px, py, dx, dy] of [[x, CY + DIE, 0, 1], [x, CY - DIE, 0, -1], [DIE, y, 1, 0], [-DIE, y, -1, 0]] as const) {
      walk([[px, py], [px + dx * 0.018, py + dy * 0.018]], PIN, () => 0);
      const from: V = [px + dx * 0.018, py + dy * 0.018];
      const spread = (i - (PINS - 1) / 2) / PINS; // outer pins fan out more
      if (dy) out(from, [0, dy], [1, 0], (p) => [p[0] + spread * 0.9, dy > 0 ? 0.62 : -0.62]);
      else out(from, [dx, 0], [0, 1], (p) => [dx * REACH, p[1] + spread * 0.5]);
    }
  }
  // Long buses along the sides, from the side traces' ends, so the board reaches every edge.
  for (let k = 0; k < 10; k++) {
    const y = -0.45 + rand() * 0.9, x0 = (0.45 + rand() * 0.4) * (k % 2 ? 1 : -1);
    walk([[x0 * 3, y], [x0, y]], TRACE, (u) => u * 0.6, rand());
  }
  if (dark) for (let i = 0; i < 260; i++) add((rand() - 0.5) * 2 * REACH, rand() - 0.5, FIELD, 0);
  return { data: new Float32Array(data), phase: new Float32Array(phase) };
}

export type BootPicture = { set(progress: number, done: boolean): void; dispose(): void };

export function createLinuxBootScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; progress: number }): BootPicture {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  container.appendChild(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(-1, 1, 0.5, -0.5, -10, 10);

  const { data, phase } = board(opts.dark);
  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(data, 4));
  geometry.setAttribute("aPhase", new BufferAttribute(phase, 1));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const target = { progress: opts.progress, done: 0 };
  const uniforms = {
    // A still picture: pulses partway in, the cores lit as far as the boot is.
    uTime: { value: opts.still ? 2.4 : 0 }, uDpr: { value: dpr },
    uProgress: { value: opts.progress }, uDone: { value: 0 },
    uColor: { value: cssColor(opts.fg, !opts.dark) }, uAccent: { value: cssColor(opts.accent, !opts.dark) },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const mesh = new Points(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);

  let w = 0, h = 0;
  const draw = () => { if (w && h) renderer.render(scene, camera); };
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    // A narrow screen zooms out a little so the chip and some of its traces still fit across.
    const half = Math.max(w / h / 2, 0.42);
    camera.left = -half; camera.right = half;
    camera.top = (half * h) / w; camera.bottom = -(half * h) / w;
    camera.updateProjectionMatrix();
    if (opts.still) draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  const ease = (u: { value: number }, to: number, k: number) => { u.value += (to - u.value) * k; };
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    const k = Math.min(1, dt * 3);
    ease(uniforms.uProgress, target.progress, k);
    ease(uniforms.uDone, target.done, k);
    draw();
  }, { still: opts.still });
  if (opts.still) draw();

  return {
    set(progress, done) {
      target.progress = done ? 1 : Math.min(1, Math.max(0, progress));
      target.done = done ? 1 : 0;
      if (!opts.still) return;
      uniforms.uProgress.value = target.progress; uniforms.uDone.value = target.done;
      draw();
    },
    dispose() {
      loop.dispose();
      watch.disconnect();
      geometry.dispose();
      material.dispose();
      canvas.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
