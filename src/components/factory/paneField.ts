// Everything the preview pane shows around the app, in one field of points:
//   boot     the mark forming as Linux boots, with the word ("Starting", then "Ready") in points under it.
//   idle     nothing built yet: the points morph through kinds of app (paneShapes.ts UIS), each
//            held for a beat with its name under it, to show what you can build.
//   working  the agent at work: lines of code typed out bar by bar behind a caret, the file it is
//            in named above them; each write or edit streams more, and a new file starts a new page.
//   failed   a faint red scatter, still: nothing moves behind an error.
//   reveal   the app's first page, outlined: the points leave what they were showing and settle
//            on the page's real boxes and lines of text (read from its DOM, PreviewPane's outlineOf),
//            hold there a beat, and fade with the ground as the page itself comes up in their place.
// One THREE.Points draw call on the pane's one renderer (paneGl.ts). Every picture is a layout:
// one target per point (where it goes, what kind of point it is), sampled on the CPU from SVG
// (three's SVGLoader, MeshSurfaceSampler) and text (the browser's own text rendering, in the UI's
// font). The shader blends the last layout into the next, so every change is a morph of the same
// points. Imported only when the pane needs it (it pulls in three).
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, MathUtils, Mesh, NormalBlending,
  OrthographicCamera, Points, Scene, ShaderMaterial, ShapeGeometry, Timer, Vector3,
} from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import { watchLayout } from "@/ui/popout";
import { borrowRenderer } from "./paneGl";
import { CODE, CODE_LINES, FILES, UIS, code } from "./paneShapes";
import { cssColor, markPoint } from "./voidField";
import { createPaneTerminal } from "./paneTerminal";
import type { TermLine } from "./WorkTerminal";

export type PaneMode = "boot" | "idle" | "working" | "failed" | "reveal";
/** A DOM box in the pane, CSS pixels. */
export type Box = { x: number; y: number; w: number; h: number; px?: number };
/** A page's shape in pane CSS px: its boxes (corner radius, accent) and its lines of text. */
export type Outline = { boxes: (Box & { r: number; accent: boolean })[]; lines: { x0: number; x1: number; y: number; h: number }[] };
/** Where the DOM leaves room: the mark (centre, radius), the word under it, the picture, the words under that. */
export type PaneLayout = { mark?: [number, number, number]; word?: Box; box?: Box; caption?: Box; term?: Box };

export type PaneField = {
  /** The state to morph to; null fades the points out (the caller disposes after). */
  setMode(mode: PaneMode | null): void;
  setLayout(layout: PaneLayout): void;
  /** Boot progress (0..1) and the word under the mark. */
  setBoot(progress: number, word: string): void;
  /** What the agent is doing (the factory's activity): a write streams lines, a file name starts that file. */
  setActivity(activity: string): void;
  /** The working scene's terminal: this turn's commands (paneTerminal.ts). */
  setTerminal(lines: TermLine[]): void;
  /** The page the reveal outlines (set before the mode). */
  setOutline(outline: Outline | null): void;
  setColors(fg: string, accent: string, danger: string, dark: boolean): void;
  /** False while the pane is out of sight (another tab, another pane fullscreen): no frames. */
  setVisible(visible: boolean): void;
  dispose(): void;
};

// Kinds of point, as the shader reads them (a target's w: kind, plus 0.5 for the accent).
const FIELD = 0, MARK = 1, TEXT = 2, UI = 3, CODEBAR = 4, CARET = 5, SCATTER = 6;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uHalf;
uniform float uMix;       // last layout (A) to next (B)
uniform float uBootP;     // how far the mark has formed
uniform float uHeadA;     // how far each layout's code is typed, 0..1
uniform float uHeadB;
uniform vec2 uCaretA;
uniform vec2 uCaretB;
uniform float uBlink;
uniform vec2 uPointer;
uniform float uPointerOn;
uniform float uTextAlpha; // type's strength: as strong as the mark in either theme
uniform float uCalm;      // 1 while the agent works: the field nearly still, no stray blue
uniform float uSwap;      // 1 for one file's code to the next: a fade, not a flight
uniform float uLight;     // 1 on the light theme: ink, so no stray specks, larger firmer points, less shimmer
attribute vec3 aStart;    // drifting home, half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: phase, y: drift speed and morph delay, z: size, w: arc side
attribute vec4 aA;        // a target in the last layout: x, y (CSS px), z: when (a threshold or a typing order), w: kind (+0.5 accent)
attribute vec4 aB;        // the same in the next
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vDot;
varying float vGlow;

const float PI = 3.14159265;

vec2 wander(float t, float ph) {
  return vec2(sin(t + ph) + 0.5 * sin(1.7 * t + 2.0 * ph), cos(0.8 * t + 1.3 * ph) + 0.5 * cos(1.3 * t + ph));
}

// One layout's say for this point: where, how strong, how big, how blue, how red, how firm (no pointer lean).
void place(vec4 T, float head, vec2 caret, vec2 drift, float depth, out vec2 p, out float a, out float s, out float tint, out float danger, out float firm, out float dt) {
  float kind = floor(T.w + 0.01);
  float acc = step(0.25, fract(T.w));
  vec2 shim = vec2(sin(uTime * 1.3 + aSeed.x * 7.0), cos(uTime * 1.1 + aSeed.x * 5.0));
  // On light the drifting field is not drawn: grey specks on a pale ground read as dirt. Points fade in as they arrive.
  p = drift; a = (0.07 + 0.2 * depth) * (1.0 - uLight); s = (0.9 + 1.2 * aSeed.z) * mix(0.75, 1.0, depth);
  shim *= 1.0 - 0.7 * uLight;
  tint = step(0.95, fract(aSeed.x * 5.3)) * 0.8 * (1.0 - uCalm); danger = 0.0; firm = 0.0; dt = 0.0;
  if (kind == ${MARK}.0) {
    // The dot's points carry 2 on their threshold.
    float isDot = step(1.5, T.z);
    float c = smoothstep(T.z - 2.0 * isDot - 0.16, T.z - 2.0 * isDot + 0.02, uBootP);
    c = c * c * (3.0 - 2.0 * c);
    // The dot draws a smaller core in a halo: its sprite is a little larger to hold the glow.
    p = mix(drift, T.xy + shim * 0.9, c); a = mix(a, mix(0.92, 0.78, uLight), c); s = mix(s, mix(2.3, 2.0, uLight) * mix(1.0, 1.35, isDot), c); tint = acc * 0.85 * c; dt = isDot * c;
  } else if (kind == ${TEXT}.0) {
    // Type: still on its grid, as strong as the mark.
    p = T.xy; a = uTextAlpha; s = 1.5; tint = 0.0; firm = 1.0;
  } else if (kind == ${UI}.0) {
    p = T.xy + shim * 0.45; a = mix(0.8, 0.85, uLight); s = mix(1.75, 2.1, uLight); tint = acc * 0.9;
  } else if (kind == ${CODEBAR}.0) {
    // Written in with the caret: a few px into place, left to right; nothing flies in.
    float typed = smoothstep(T.z, T.z + 0.01, head);
    p = T.xy + vec2(-5.0 * (1.0 - typed), 0.0); a = mix(0.86, 0.85, uLight) * typed; s = mix(1.7, 2.0, uLight); tint = acc * 0.55 * typed; firm = 1.0;
  } else if (kind == ${CARET}.0) {
    p = caret + T.xy; a = 0.95 * uBlink; s = mix(1.9, 2.1, uLight); tint = 1.0; firm = 1.0;
  } else if (kind == ${SCATTER}.0) {
    p = aStart.xy * uHalf; a = (0.07 + 0.15 * depth) * step(0.5, fract(aSeed.x * 3.17)); danger = 1.0; tint = 0.0;
  }
}

void main() {
  float depth = 0.45 + 0.55 * aStart.z;
  float t = uTime * aSeed.y;
  vec2 drift = aStart.xy * uHalf + wander(t, aSeed.x) * 18.0 * depth * (1.0 - 0.85 * uCalm);
  vec2 pa, pb; float aa, ab, sa, sb, ta, tb, da, db, fa, fb, ga, gb;
  place(aA, uHeadA, uCaretA, drift, depth, pa, aa, sa, ta, da, fa, ga);
  place(aB, uHeadB, uCaretB, drift, depth, pb, ab, sb, tb, db, fb, gb);
  // Each point leaves a little later than the last, and travels on an arc.
  float m = clamp((uMix - fract(aSeed.y * 7.13) * 0.35) / 0.65, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec2 d = pb - pa;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 pos = mix(pa, pb, m) + side * sin(m * PI) * length(d) * 0.18 * (aSeed.w - 0.5);
  float alpha = mix(aa, ab, m), size = mix(sa, sb, m), tint = mix(ta, tb, m);
  if (uSwap > 0.5) {
    // One file to the next: the old lines and name fade where they are (~0.3 s), then the new appear in place.
    float gone = clamp(uMix / 0.2, 0.0, 1.0), come = clamp((uMix - 0.2) / 0.2, 0.0, 1.0);
    pos = gone < 1.0 ? pa : pb;
    alpha = gone < 1.0 ? aa * (1.0 - gone) : ab * come;
    size = gone < 1.0 ? sa : sb;
    tint = gone < 1.0 ? ta : tb;
  }
  // The idle field leans toward the pointer; words and code stay put.
  vec2 toP = uPointer - pos;
  pos += toP * 0.1 * depth * uPointerOn * (1.0 - mix(fa, fb, m)) * exp(-dot(toP, toP) / (2.0 * 200.0 * 200.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  gl_PointSize = size * uDpr;
  vDot = mix(ga, gb, m);
  // A slow wave of light through the dot, across it and around.
  float wave = 0.5 + 0.5 * sin(uTime * 1.9 - (pos.x * 0.21 + pos.y * 0.13) + aSeed.x * 1.5);
  vGlow = vDot * wave * wave;
  vAlpha = alpha;
  vTint = tint;
  vDanger = mix(da, db, m);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform float uOpacity;
uniform float uLight;
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vDot;
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // On light a firmer core, so neighbours join into a stroke instead of a stipple.

  // The mark's dot (vDot): a small bright core in a soft halo, lit by the wave passing through it (vGlow),
  // a touch lighter and more violet where the wave is. Every other point: the plain round one.
  float core = 1.0 - smoothstep(mix(0.15, 0.22, uLight), 0.5, d); // edges in order: reversed ones are undefined in GLSL
  float spark = (1.0 - smoothstep(0.08, 0.26, d)) * (0.7 + 0.3 * vGlow);
  float halo = (1.0 - smoothstep(0.0, 0.5, d)) * (0.14 + 0.3 * vGlow) * (1.0 - 0.4 * uLight);
  float shape = mix(core, max(spark, halo), vDot);
  vec3 accent = mix(uAccent, min(uAccent * vec3(1.06, 0.92, 1.28) + 0.1, 1.0), vGlow * vDot);
  gl_FragColor = vec4(mix(mix(uColor, accent, vTint), uDanger, vDanger * 0.85), shape * vAlpha * uOpacity);
}`;

/** Seconds: a morph, an app held in the idle cycle, "Ready" held before it, a file typed out, a typed file held, the morph onto a page's outline. */
const MORPH = 1.6, HOLD_UI = 3.2, HOLD_READY = 1.4, TYPE_FILE = 9, HOLD_FILE = 1.4, MORPH_REVEAL = 0.5;

type CodeVerb = "new" | "edit" | "open";
const MONO = `"Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace`;
/** The changed block in an edit: four lines, starting somewhere in the file's body. */
const editStart = (variant: number) => Math.min(CODE_LINES - 5, 3 + (variant % 8));

type Layout =
  | { kind: "boot"; word: string }
  | { kind: "idle"; ui: number }
  // verb: new (typed from the top), edit (the rest there, a few lines typed in as a change), open (all there).
  | { kind: "code"; variant: number; file: string; verb: CodeVerb }
  | { kind: "failed" }
  | { kind: "outline"; v: number };
const same = (a: Layout | null, b: Layout | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `n` points evenly over the ink of `text` in the UI's font, rasterised by the browser: at a scale
 * that gives about one ink pixel per point, so the points sit on a fine even grid (solid stems,
 * clean edges), in CSS px.
 */
function textPoints(text: string, at: { x: number; y: number; px: number; align: "center" | "left" }, n: number, rand: () => number, weight = 500, family = `"Geist Variable", ui-sans-serif, system-ui, sans-serif`) {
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
    for (let i = 3; i < data.length; i += 4) if (data[i] >= 110) ink.push((i - 3) / 4);
    return { ink, w, h };
  };
  const first = raster(1);
  if (!first.ink.length) return [];
  const S = Math.min(5, Math.max(1, Math.sqrt(n / first.ink.length)));
  const { ink, w, h } = raster(S);
  // Every ink pixel once, at its centre; a random few left out (or doubled) to make up `n`.
  for (let i = ink.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ink[i], ink[j]] = [ink[j], ink[i]]; }
  const left = at.align === "center" ? at.x - w / S / 2 : at.x - 2;
  const top = at.y - h / S / 2;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p = ink[k % ink.length];
    const extra = k >= ink.length ? 0.35 : 0;
    out.push([left + ((p % w) + 0.5 + (rand() - 0.5) * extra) / S, top + (Math.floor(p / w) + 0.5 + (rand() - 0.5) * extra) / S]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Points along an SVG's strokes (three's SVGLoader; Path.getSpacedPoints), shared out by length, in SVG units: [x, y, accent]. */
const strokeCache = new Map<string, [number, number, number][]>();
function strokePoints(svg: string, n: number, rand: () => number, jitter = 1) {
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

/** Points over an SVG's filled shapes (three's SVGLoader.createShapes, ShapeGeometry, MeshSurfaceSampler), by area, in SVG units: [x, y, accent]. */
const fillCache = new Map<string, [number, number, number][]>();
function fillPoints(svg: string, n: number, rand: () => number) {
  const key = `${n}:${svg}`;
  const hit = fillCache.get(key);
  if (hit) return hit;
  const parts = new SVGLoader().parse(svg).paths.map((p) => {
    const geometry = new ShapeGeometry(SVGLoader.createShapes(p));
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    return { geometry, accent: (p.userData?.node as Element).hasAttribute("data-accent") ? 1 : 0, area: (b.max.x - b.min.x) * (b.max.y - b.min.y) };
  });
  const total = parts.reduce((a, p) => a + p.area, 0);
  const v = new Vector3();
  const out: [number, number, number][] = [];
  for (const part of parts) {
    const sampler = new MeshSurfaceSampler(new Mesh(part.geometry));
    // Seeded, so a file looks the same each time (three has setRandomGenerator; its types lag).
    (sampler as unknown as { setRandomGenerator(f: () => number): void }).setRandomGenerator(rand);
    sampler.build();
    const k = Math.max(1, Math.round((part.area / total) * n));
    for (let i = 0; i < k; i++) { sampler.sample(v); out.push([v.x, v.y, part.accent]); }
    part.geometry.dispose();
  }
  fillCache.set(key, out);
  return out;
}

/** A rounded box's edge as a closed polyline (each corner a quarter circle in 6 steps). */
function roundedPath(b: Box & { r: number }): [number, number][] {
  const r = Math.max(0, Math.min(b.r, b.w / 2, b.h / 2));
  const out: [number, number][] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  };
  corner(b.x + b.w - r, b.y + r, -Math.PI / 2);
  corner(b.x + b.w - r, b.y + b.h - r, 0);
  corner(b.x + r, b.y + b.h - r, Math.PI / 2);
  corner(b.x + r, b.y + r, Math.PI);
  out.push(out[0]);
  return out;
}

/** `n` points spread evenly by length over closed polylines, each with its accent: [x, y, accent]. */
function alongPaths(paths: { pts: [number, number][]; accent: number }[], n: number, rand: () => number, jitter = 1): [number, number, number][] {
  const lens = paths.map((p) => p.pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - p.pts[i][0], q[1] - p.pts[i][1]), 0));
  const total = lens.reduce((a, l) => a + l, 0);
  if (!total) return [];
  const out: [number, number, number][] = [];
  paths.forEach((p, k) => {
    const m = Math.max(4, Math.round((lens[k] / total) * n));
    const step = lens[k] / m;
    let seg = 0, into = rand() * step, segLen = 0;
    for (let i = 0; i < m; i++) {
      let d = into + i * step;
      for (seg = 0; seg < p.pts.length - 1; seg++) {
        segLen = Math.hypot(p.pts[seg + 1][0] - p.pts[seg][0], p.pts[seg + 1][1] - p.pts[seg][1]);
        if (d <= segLen) break;
        d -= segLen;
      }
      const a = p.pts[Math.min(seg, p.pts.length - 2)], b = p.pts[Math.min(seg + 1, p.pts.length - 1)];
      const f = segLen ? Math.min(1, d / segLen) : 0;
      out.push([a[0] + (b[0] - a[0]) * f + (rand() - 0.5) * 0.8 * jitter, a[1] + (b[1] - a[1]) * f + (rand() - 0.5) * 0.8 * jitter, p.accent]);
    }
  });
  return out;
}

export function createPaneField(container: HTMLElement, opts: { count: number; still: boolean; mode: PaneMode | null }): PaneField {
  let alive = true, revoked = false;
  const lease = borrowRenderer(container, () => { revoked = true; alive = false; pause(); }, "pane");
  const renderer = lease.renderer;
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);
  const N = opts.count;
  // The points are in blocks, so a morph keeps them local: words to words, pictures to pictures.
  const NT = Math.round(N * 0.42), NS = Math.round(N * 0.45);
  const rand = () => MathUtils.seededRandom();

  MathUtils.seededRandom(0x0e0e);
  const start = new Float32Array(N * 3);
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    start.set([rand() * 2.2 - 0.1, rand() * 2.2 - 0.1, rand()], i * 3);
    seed.set([rand() * 6.283, 0.08 + rand() * 0.22, rand(), rand()], i * 4);
  }
  const A = new Float32Array(N * 4), B = new Float32Array(N * 4);
  const aA = new BufferAttribute(A, 4).setUsage(DynamicDrawUsage), aB = new BufferAttribute(B, 4).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("aStart", new BufferAttribute(start, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aA", aA);
  geometry.setAttribute("aB", aB);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
  geometry.boundingSphere = null;

  const uniforms = {
    uTime: { value: 8 }, uDpr: { value: 1 }, uHalf: { value: [1, 1] as [number, number] },
    uMix: { value: 1 }, uBootP: { value: 0 }, uHeadA: { value: 1 }, uHeadB: { value: 0 },
    uCaretA: { value: [0, 0] as [number, number] }, uCaretB: { value: [0, 0] as [number, number] }, uBlink: { value: 1 },
    uPointer: { value: [0, 0] as [number, number] }, uPointerOn: { value: 0 }, uTextAlpha: { value: 0.6 }, uCalm: { value: 0 }, uSwap: { value: 0 }, uLight: { value: 0 },
    uColor: { value: new Color(0x222222) }, uAccent: { value: new Color(0x3b6ff5) }, uDanger: { value: new Color(0xd04030) },
    uOpacity: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  const terminal = createPaneTerminal(uniforms, { text: textPoints, frame: (b, n, r) => alongPaths([{ pts: roundedPath(b), accent: 0 }], n, r) });
  scene.add(terminal.points);

  // --- layouts --------------------------------------------------------------------------
  let w = 0, h = 0, visible = true;
  let boxes: PaneLayout = {};
  const markAt = () => boxes.mark ?? [w / 2, h * 0.4, Math.min(w, h) * 0.09];
  const pic = (): Box => boxes.box ?? { x: w * 0.15, y: h * 0.2, w: w * 0.7, h: w * 0.7 * 0.62 };
  const toBox = (b: Box, sx: number, sy: number): [number, number] => [b.x + (sx / 1000) * b.w, b.y + (sy / 620) * b.h];
  /** Each code layout's lines in CSS px, for the caret. */
  let linesA: { y: number; x0: number; x1: number }[] = [], linesB: typeof linesA = [];
  /** The page the reveal outlines, and its version (a new one is a new layout). */
  let outline: Outline | null = null, outlineV = 0;
  /** How far points scatter off a stroke: less on light, where ink shows every stray. */
  let jitter = 1;

  function build(l: Layout, into: Float32Array) {
    into.fill(0); // FIELD everywhere to begin with
    MathUtils.seededRandom(0x5eed);
    const put = (i: number, x: number, y: number, z: number, kind: number, accent = 0) => into.set([x, y, z, kind + accent * 0.5], i * 4);
    const fillText = (pts: [number, number][]) => pts.slice(0, NT).forEach(([x, y], i) => put(i, x, y, 0, TEXT));
    /** The picture block, sorted top to bottom and left to right, so a morph moves each point a short way. */
    const fillPic = (pts: [number, number, number, number, number][]) => {
      pts.sort((p, q) => Math.floor(p[1] / 28) - Math.floor(q[1] / 28) || p[0] - q[0]);
      pts.slice(0, NS).forEach(([x, y, z, kind, accent], i) => put(NT + i, x, y, z, kind, accent));
    };
    let lines: typeof linesA = [];
    if (l.kind === "failed") {
      for (let i = 0; i < N; i++) put(i, 0, 0, 0, SCATTER);
    } else if (l.kind === "outline") {
      // Words to lines of text, pictures to boxes: each block lands on what it looks most like.
      const o = outline ?? { boxes: [], lines: [] };
      const text = o.lines.length
        ? alongPaths(o.lines.map((ln) => ({ pts: [[ln.x0, ln.y], [ln.x1, ln.y]] as [number, number][], accent: 0 })), NT, rand, jitter)
            .map(([x, y]) => { const ln = o.lines.find((q) => Math.abs(q.y - y) < 1.5 && x >= q.x0 - 2 && x <= q.x1 + 2); return [x, y + (rand() - 0.5) * (ln ? ln.h * 0.42 : 4)] as [number, number]; })
        : [];
      text.sort((a, b) => Math.floor(a[1] / 28) - Math.floor(b[1] / 28) || a[0] - b[0]);
      text.slice(0, NT).forEach(([x, y], i) => put(i, x, y, 0, UI));
      fillPic(alongPaths(o.boxes.map((b) => ({ pts: roundedPath(b), accent: b.accent ? 1 : 0 })), NS, rand, jitter).map(([x, y, accent]) => [x, y, 0, UI, accent]));
    } else if (l.kind === "boot") {
      const [cx, cy, r] = markAt();
      const wb = boxes.word ?? { x: cx - 100, y: cy + r * 1.9, w: 200, h: 34 };
      fillText(textPoints(l.word, { x: wb.x + wb.w / 2, y: wb.y + wb.h / 2, px: wb.px ?? wb.h * 0.7, align: "center" }, NT, rand));
      fillPic(Array.from({ length: NS }, () => {
        const [mx, my, dot] = markPoint(rand);
        // On dark a few arch points glint blue too; on light the blue stays on the dot (same rand() calls either way).
        return [cx + mx * r, cy - my * r, Math.pow(rand(), 0.85) * 0.92 + 0.04 + (dot ? 2 : 0), MARK, dot || (rand() < 0.05 && jitter === 1) ? 1 : 0];
      }));
    } else if (l.kind === "idle") {
      const b = pic(), ui = UIS[l.ui % UIS.length];
      const cb = boxes.caption ?? { x: b.x, y: b.y + b.h + 16, w: b.w, h: 30 };
      fillText(textPoints(ui.name, { x: cb.x + cb.w / 2, y: cb.y + cb.h / 2, px: cb.h * 0.72, align: "center" }, NT, rand));
      fillPic(strokePoints(ui.svg, NS, rand, jitter).map(([sx, sy, accent]) => [...toBox(b, sx, sy), 0, UI, accent]));
    } else {
      // An editor: a window with the file's tab (and what is happening to it), a gutter of line
      // numbers, and the code. New: typed from the top. Edit: the file is there and a block of
      // lines is typed in as the change, marked in the gutter. Open: all of it there.
      const b = pic(), page = code(l.variant);
      const all = page.lines.map((ln) => { const [x0, y] = toBox(b, ln.x0, ln.y); return { y, x0, x1: toBox(b, ln.x1, ln.y)[0] }; });
      const s0 = editStart(l.variant), changed = (line: number) => l.verb === "edit" && line >= s0 && line < s0 + 4;
      // The caret goes where the typing is: the whole file, the changed block, or the end.
      lines = l.verb === "edit" ? all.slice(s0, s0 + 4) : l.verb === "open" ? all.slice(-1) : all;
      const namePx = Math.max(12, b.h * 0.04);
      const [nx, ny] = toBox(b, 44, CODE.nameY);
      const name = textPoints(l.file, { x: nx, y: ny, px: namePx, align: "left" }, Math.round(NT * 0.58), rand);
      const nameEnd = name.reduce((m, p) => Math.max(m, p[0]), nx);
      const badge = l.verb === "new" ? "New file" : l.verb === "edit" ? "Edited" : "Open";
      const badgePts = textPoints(badge, { x: nameEnd + namePx * 0.9, y: ny, px: namePx * 0.78, align: "left" }, Math.round(NT * 0.14), rand, 500);
      // Line numbers, small and quiet, in the gutter.
      const nums: [number, number][] = [];
      page.lines.forEach((ln, i) => {
        const [gx, gy] = toBox(b, 40, ln.y);
        nums.push(...textPoints(String(i + 1), { x: gx - namePx * 0.35 * String(i + 1).length, y: gy, px: namePx * 0.72, align: "left" }, Math.round((NT * 0.24) / CODE_LINES), rand, 400, MONO));
      });
      name.slice(0, NT).forEach(([x, y], i) => put(i, x, y, 0, TEXT));
      let t = name.length;
      badgePts.forEach(([x, y]) => { if (t < NT) put(t++, x, y, 0, UI, 1); });
      nums.forEach(([x, y]) => { if (t < NT) put(t++, x, y, 0, UI); });

      // The window: its frame, the tab bar's line with the tab open over it, the gutter's edge, and an edit's mark.
      const px = (sx: number, sy: number) => toBox(b, sx, sy);
      const tabR = Math.min(1000, (nameEnd - b.x) / b.w * 1000 + (badgePts.length ? (badge.length * namePx * 0.5 + namePx * 1.6) / b.w * 1000 : 0) + 28);
      const paths: { pts: [number, number][]; accent: number }[] = [
        { pts: roundedPath({ x: b.x, y: b.y, w: b.w, h: b.h, r: Math.min(14, b.h * 0.03) }), accent: 0 },
        { pts: [px(0, 84), px(16, 84)], accent: 0 },
        { pts: [px(16, 84), px(16, 22), px(tabR, 22), px(tabR, 84)], accent: 0 },
        { pts: [px(tabR, 84), px(1000, 84)], accent: 0 },
        { pts: [px(58, 96), px(58, 600)], accent: 0 },
      ];
      if (l.verb === "edit") {
        const top = page.lines[s0].y - CODE.step / 2, bottom = page.lines[s0 + 3].y + CODE.step / 2;
        paths.push({ pts: [px(62, top), px(62, bottom)], accent: 1 }, { pts: [px(64, top), px(64, bottom)], accent: 1 });
      }
      const NF = Math.round(NS * 0.16), NC = 40;
      const chrome = alongPaths(paths, NF, rand).map(([x, y, accent]): [number, number, number, number, number] => [x, y, 0, UI, accent]);

      const caretH = (CODE.bar / 620) * b.h * 1.5;
      const bars = fillPoints(page.svg, NS - NC - chrome.length, rand).map(([sx, sy, accent]): [number, number, number, number, number] => {
        const line = Math.min(CODE_LINES - 1, Math.max(0, Math.round((sy - CODE.top) / CODE.step)));
        const ln = page.lines[line];
        const f = ln.x1 > ln.x0 ? Math.min(1, Math.max(0, (sx - ln.x0) / (ln.x1 - ln.x0))) : 0;
        // When it is typed: a new file in order, an edit's block in order and the rest at once, an open file all at once.
        const z = l.verb === "new" ? (line + f) / CODE_LINES : changed(line) ? (line - s0 + f) / 4 : 0;
        return [...toBox(b, sx, sy), z, CODEBAR, changed(line) ? 1 : accent];
      });
      const caret = Array.from({ length: NC }, (): [number, number, number, number, number] => [(rand() - 0.5) * 2.4, (rand() - 0.5) * caretH, 0, CARET, 1]);
      bars.sort((p, q) => p[2] - q[2]);
      bars.concat(chrome, caret).slice(0, NS).forEach(([x, y, z, kind, accent], i) => put(NT + i, x, y, z, kind, accent));
    }
    return lines;
  }

  let layoutA: Layout | null = null, layoutB: Layout | null = null, pending: Layout | null = null;
  let held = 0; // seconds the next layout has been fully in place
  const upload = () => { aA.needsUpdate = true; aB.needsUpdate = true; };
  /** Morph to `l` (after the morph in hand, if there is one; the latest wish wins). */
  function want(l: Layout) {
    if (same(l, pending) || (!pending && same(l, layoutB))) return;
    pending = l;
    if (opts.still || !layoutB) {
      // Nothing to morph from (or no motion): the layout, at once.
      layoutA = layoutB = l; pending = null;
      linesA = linesB = build(l, B); A.set(B);
      uniforms.uMix.value = 1; uniforms.uHeadA.value = uniforms.uHeadB.value = opts.still ? 1 : 0;
      upload(); held = 0; wake();
      return;
    }
    if (uniforms.uMix.value >= 1) advance();
    wake();
  }
  function advance() {
    if (!pending) return;
    A.set(B); layoutA = layoutB; linesA = linesB;
    uniforms.uHeadA.value = uniforms.uHeadB.value; uniforms.uCaretA.value = [...uniforms.uCaretB.value];
    uniforms.uSwap.value = layoutA?.kind === "code" && pending.kind === "code" ? 1 : 0;
    linesB = build(pending, B); layoutB = pending; pending = null;
    uniforms.uHeadB.value = 0;
    uniforms.uMix.value = 0;
    held = 0;
    upload();
  }
  /** The DOM moved or the pane resized: both layouts again, where they now are. */
  function relayout() {
    if (layoutA) linesA = build(layoutA, A);
    if (layoutB) linesB = build(layoutB, B);
    if (opts.still && layoutB) A.set(B);
    upload(); wake();
  }

  // --- the states -------------------------------------------------------------------------
  let mode: PaneMode | null = null, last: PaneMode | null = null;
  let bootGoal = 0, word = "Starting", fileN = 0, variant = 0, burst = 0;
  let pointerGoal = 0;
  const caretAt = (lines: typeof linesA, head: number): [number, number] => {
    if (!lines.length) return [0, 0];
    const p = Math.min(0.9999, head) * lines.length, i = Math.floor(p), ln = lines[i];
    return [ln.x0 + (p - i) * (ln.x1 - ln.x0) + 3, ln.y];
  };
  const nextFile = () => FILES[++fileN % FILES.length];
  function enter(next: PaneMode | null) {
    if (next === "boot") want({ kind: "boot", word });
    else if (next === "idle") want(last === "boot" ? { kind: "boot", word: "Ready" } : { kind: "idle", ui: 0 });
    else if (next === "working") want(layoutB?.kind === "code" ? layoutB : { kind: "code", variant, file: FILES[fileN % FILES.length], verb: "new" });
    else if (next === "failed") want({ kind: "failed" });
    else if (next === "reveal") want({ kind: "outline", v: outlineV });
  }

  // --- frames -----------------------------------------------------------------------------
  const resize = () => {
    if (revoked) return;
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    const dpr = Math.min(view().devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uDpr.value = dpr;
    camera.left = 0; camera.right = w; camera.top = 0; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uHalf.value = [w / 2, h / 2];
    relayout();
  };
  // The pane can move into its own window (src/ui/popout.ts): frames, listeners and the size come from the window it is in.
  const view = () => (container.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  let bound: (Window & typeof globalThis) | null = null;
  const bind = () => {
    const v = view();
    if (v === bound) return;
    pause();
    if (bound) { bound.document.removeEventListener("visibilitychange", onVis); bound.removeEventListener("pointermove", onMove); }
    bound = v;
    v.document.addEventListener("visibilitychange", onVis);
    if (!opts.still) v.addEventListener("pointermove", onMove, { passive: true });
    wake();
  };
  const unwatch = watchLayout(container, () => { bind(); resize(); });

  let raf = 0, rafIn: Window | null = null, acc = 0, resting = false;
  const timer = new Timer();
  const draw = () => {
    if (!w || !h || revoked) return;
    if (opts.still) {
      uniforms.uOpacity.value = mode ? 1 : 0;
      terminal.settle(mode === "working");
      uniforms.uBootP.value = bootGoal;
      uniforms.uCaretA.value = uniforms.uCaretB.value = caretAt(linesB, 1);
    }
    renderer.render(scene, camera);
  };
  const frame = (now: number) => {
    raf = rafIn!.requestAnimationFrame(frame);
    // The frame's own (vsync) time, not performance.now() when the callback runs: that lags by
    // whatever the main thread did first, so the steps would wobble and the motion judder. A
    // popped-out pane's times count from another origin: its first step after a move is clamped.
    timer.update(now);
    acc += Math.min(0.1, Math.max(0, timer.getDelta()));
    if (acc < 1 / 62) return;
    const step = acc; acc = 0;
    if (!w || !h) return;
    let moving = false;
    const U = uniforms;
    // The morph in hand, then the next one.
    if (U.uMix.value < 1) { U.uMix.value = Math.min(1, U.uMix.value + step / (layoutB?.kind === "outline" ? MORPH_REVEAL : MORPH)); moving = true; }
    else if (pending) { advance(); moving = true; }
    else held += step;
    const op = mode ? 1 : 0;
    // Out with the ground (PaneScene fades it over 0.4 s): still a dissolve, not a cut.
    U.uOpacity.value = MathUtils.damp(U.uOpacity.value, op, mode ? 2.5 : 7, step);
    if (Math.abs(op - U.uOpacity.value) > 0.002) moving = true;
    U.uBootP.value = MathUtils.damp(U.uBootP.value, bootGoal, mode === "boot" ? 3 : 5, step);
    U.uPointerOn.value = MathUtils.damp(U.uPointerOn.value, pointerGoal, 1.5, step);
    U.uCalm.value = MathUtils.damp(U.uCalm.value, mode === "working" ? 1 : 0, 1.5, step);
    if (terminal.step(step, mode === "working")) moving = true;
    burst = Math.max(0, burst - step / 2.2);
    // Idle: "Ready" for a moment, then one app after another.
    if (mode === "idle" && U.uMix.value >= 1 && !pending && layoutB) {
      if (layoutB.kind === "boot" && held > HOLD_READY) want({ kind: "idle", ui: 0 });
      else if (layoutB.kind === "idle" && held > HOLD_UI) want({ kind: "idle", ui: layoutB.ui + 1 });
    }
    // Working: type the file out (faster while the agent writes), hold it, then the next file.
    if (layoutB?.kind === "code") {
      if (U.uMix.value > 0.5 && U.uHeadB.value < 1) {
        U.uHeadB.value = Math.min(1, U.uHeadB.value + (step / TYPE_FILE) * (1 + 0.8 * burst));
        held = 0;
      }
      if (mode === "working" && U.uHeadB.value >= 1 && held > HOLD_FILE && !pending) want({ kind: "code", variant: ++variant, file: nextFile(), verb: "new" });
      U.uCaretB.value = caretAt(linesB, U.uHeadB.value);
      const typing = U.uHeadB.value < 1 && U.uMix.value > 0.5;
      U.uBlink.value = typing || Math.sin(U.uTime.value * 6) > -0.2 ? 1 : 0.12;
    }
    // A still state at rest: draw this frame and stop until something changes.
    const still = mode === "failed" || !mode;
    if (!still || moving) U.uTime.value += step;
    draw();
    if (still && !moving && !pending) { resting = true; pause(); }
  };
  function run() {
    if (!alive || raf || !visible || view().document.visibilityState !== "visible") return;
    if (opts.still) { draw(); return; }
    if (resting) return;
    rafIn = view();
    // three's Timer: frame deltas, reset after a hidden page so the first one isn't huge.
    timer.disconnect();
    timer.connect(rafIn.document);
    timer.reset();
    raf = rafIn.requestAnimationFrame(frame);
  }
  function pause() { if (raf) rafIn?.cancelAnimationFrame(raf); raf = 0; }
  /** Something changed: draw again (and run, unless the scene is still). */
  function wake() { resting = false; run(); }
  function onVis() { if (view().document.visibilityState === "visible") wake(); else pause(); }
  function onMove(e: PointerEvent) {
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
    if (inside) uniforms.uPointer.value = [x, y];
    pointerGoal = inside && mode === "idle" ? 1 : 0;
  }
  // The UI's font may still be loading: lay the words out again once it is in.
  void document.fonts?.ready.then(() => { if (alive) relayout(); });

  const api: PaneField = {
    setMode(next) {
      if (next === mode) return;
      last = mode;
      mode = next;
      if (mode !== "idle") pointerGoal = 0;
      enter(mode);
      wake();
    },
    setLayout(l) {
      // A state's DOM leaves only its own boxes: keep the last of the others, so a morph out of a state stays where it was.
      const next: PaneLayout = { ...boxes };
      for (const k of ["mark", "word", "box", "caption", "term"] as const) if (l[k]) (next as Record<string, unknown>)[k] = l[k];
      terminal.setBox(next.term);
      if (JSON.stringify(next) === JSON.stringify(boxes)) return;
      boxes = next;
      relayout();
    },
    setBoot(p, next) {
      bootGoal = Math.max(bootGoal, Math.min(1, p));
      if (next !== word) { word = next; if (mode === "boot") want({ kind: "boot", word }); }
      if (opts.still) wake();
    },
    setActivity(activity) {
      if (!activity) return;
      burst = 1;
      // A file the agent names: its own page of code.
      const file = activity.match(/[\w@~.-]+(?:\/[\w@~.-]+)*\.(?:jsx?|tsx?|mjs|cjs|css|json|md|html)\b/)?.[0];
      // What the agent is doing to it (the factory's activity: "writing …", "editing …", "reading …").
      const verb: CodeVerb = /^writing\b/.test(activity) ? "new" : /^editing\b/.test(activity) ? "edit" : /^reading\b/.test(activity) ? "open" : "new";
      if (file && mode === "working" && !(layoutB?.kind === "code" && layoutB.file === file && layoutB.verb === verb)) want({ kind: "code", variant: ++variant, file, verb });
    },
    setOutline(o) {
      if (o === outline) return;
      outline = o;
      outlineV++;
      if (mode === "reveal") want({ kind: "outline", v: outlineV });
    },
    setColors(fg, accent, danger, dark) {
      uniforms.uColor.value.copy(cssColor(fg, !dark));
      uniforms.uAccent.value.copy(cssColor(accent, !dark));
      uniforms.uDanger.value.copy(cssColor(danger, !dark));
      // On dark, overlapping points add up to light; on light, they layer as ink.
      material.blending = dark ? AdditiveBlending : NormalBlending;
      terminal.setBlending(material.blending);
      uniforms.uTextAlpha.value = dark ? 0.6 : 0.8;
      uniforms.uLight.value = dark ? 0 : 1;
      material.needsUpdate = true;
      const nextJitter = dark ? 1 : 0.35;
      if (nextJitter !== jitter) { jitter = nextJitter; relayout(); }
      wake();
    },
    setTerminal(lines) { terminal.setLines(lines); wake(); },
    setVisible(v) { if (v === visible) return; visible = v; if (v) wake(); else pause(); },
    dispose() {
      alive = false;
      pause();
      bound?.document.removeEventListener("visibilitychange", onVis);
      bound?.removeEventListener("pointermove", onMove);
      unwatch();
      timer.dispose();
      geometry.dispose();
      material.dispose();
      terminal.dispose();
      lease.release();
    },
  };
  // The first state before the first frame, so no frame is ever drawn without it.
  bind();
  resize();
  api.setMode(opts.mode);
  return api;
}
