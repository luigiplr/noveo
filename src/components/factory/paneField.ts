// Everything the preview pane shows around the app, in one field of points:
//   boot     the mark forming as Linux boots, with the word ("Starting", then "Ready") in points under it.
//   idle     nothing built yet: the points morph through kinds of app (paneShapes.ts UIS, a phone app's for Expo), each
//            held for a beat with its name under it, to show what you can build.
//   working  the agent at work: lines of code typed out bar by bar behind a caret, the file it is
//            in named above them. The bars are the file's real words (paneCode.ts): a write's
//            content, an edit's change in place; until there is one, made-up files, one after another.
//   failed   a faint red scatter, still: nothing moves behind an error.
//   reveal   the app's first page, outlined: the points leave what they were showing and settle
//            on the page's real boxes and lines of text (read from its DOM, PreviewPane's outlineOf),
//            hold there a beat, and fade with the ground as the page itself comes up in their place.
// One THREE.Points draw call on the pane's one renderer (paneGl.ts). Every picture is a layout:
// one target per point (where it goes, what kind of point it is), laid out on the CPU from SVG
// (three's SVGLoader), even runs along lines and bars, and text (the browser's own text
// rendering, in the UI's font). The shader blends the last layout into the next, so every change is a morph of the same
// points. Imported only when the pane needs it (it pulls in three).
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, MathUtils, NormalBlending,
  OrthographicCamera, Points, Scene, ShaderMaterial, Timer,
} from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { watchLayout } from "@/ui/popout";
import { borrowRenderer } from "./paneGl";
import { CODE, CODE_LINES, FILES, UI_SETS, code, type UiSet } from "./paneShapes";
import { setGutterLines } from "./codeGutterLines";
import { cssColor, markPoint } from "./voidField";
import { createPaneTerminal } from "./paneTerminal";
import type { TermLine } from "./WorkTerminal";
import type { CodePage, CodeRow, CodeVerb } from "./codeRows";

export type PaneMode = "boot" | "idle" | "working" | "failed" | "reveal";
/** A DOM box in the pane, CSS pixels. */
export type Box = { x: number; y: number; w: number; h: number; px?: number };
/** A page's shape in pane CSS px: its boxes (corner radius, accent) and its lines of text. */
export type Outline = { boxes: (Box & { r: number; accent: boolean })[]; lines: { x0: number; x1: number; y: number; h: number }[] };
/** Where the DOM leaves room: the mark (centre, radius), the word under it, the picture, the words under that. */
/** uis: which examples the idle box draws (the box's data-uis), web by default. */
export type PaneLayout = { mark?: [number, number, number]; word?: Box; box?: Box; caption?: Box; term?: Box; uis?: UiSet };

export type PaneField = {
  /** The state to morph to; null fades the points out (the caller disposes after). */
  setMode(mode: PaneMode | null): void;
  setLayout(layout: PaneLayout): void;
  /** Boot progress (0..1) and the word under the mark. */
  setBoot(progress: number, word: string): void;
  /** While the stack itself starts (its dev server, WordPress): its logo (a 24-unit SVG path) in
   *  place of the mark; null for the mark. */
  setLogo(path: string | null): void;
  /** What the agent is doing (the factory's activity): any step quickens the typing. */
  setActivity(activity: string): void;
  /** The file the agent is in, as it really is (paneCode.ts); null leaves the page showing as it is. */
  setCode(page: CodePage | null): void;
  /** The working scene's terminal: this turn's commands (paneTerminal.ts). */
  setTerminal(lines: TermLine[]): void;
  /** The page the reveal outlines (set before the mode). */
  setOutline(outline: Outline | null): void;
  /** ok: a diff's added lines (the theme's --ok). */
  setColors(fg: string, accent: string, danger: string, dark: boolean, ok?: string): void;
  /** False while the pane is out of sight (another tab, another pane fullscreen): no frames. */
  setVisible(visible: boolean): void;
  dispose(): void;
};

// Kinds of point, as the shader reads them (a target's w: kind, plus 0.5 for the accent).
// FALLEN: the mark come apart where a start failed (the failed state, over a mark box): still, the dot in red.
const FIELD = 0, MARK = 1, TEXT = 2, UI = 3, CODEBAR = 4, CARET = 5, SCATTER = 6, DIFFMARK = 7, FALLEN = 8;
// A code point's diff, passed as its accent: a line the change adds (green) or removes (red).
const ADDED = 0.5, REMOVED = 1.5;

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
uniform float uSwap;      // a change to or from code, in place, line by line, never a flight: 1, or 2 from one file to the next
uniform vec3 uBar;        // code's bars: dot size (CSS px), strength of plain and accent tokens
uniform float uStir;      // 1 unless motion is reduced: the boot mark's sweep of light
uniform float uLight;     // 1 on the light theme: ink, so no stray specks, larger firmer points, less shimmer
attribute vec3 aStart;    // drifting home, half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: phase, y: drift speed and morph delay, z: size, w: arc side
attribute vec4 aA;        // a target in the last layout: x, y (CSS px), z: when (a threshold or a typing order), w: kind (+0.5 accent, +0.25 added, +0.75 removed)
attribute vec4 aB;        // the same in the next
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vAdded;
varying float vDot;
varying float vGlow;

const float PI = 3.14159265;

vec2 wander(float t, float ph) {
  return vec2(sin(t + ph) + 0.5 * sin(1.7 * t + 2.0 * ph), cos(0.8 * t + 1.3 * ph) + 0.5 * cos(1.3 * t + ph));
}

// One layout's say for this point: where, how strong, how big, how blue, how red, how green, how firm (no pointer lean).
void place(vec4 T, float head, vec2 caret, vec2 drift, float depth, out vec2 p, out float a, out float s, out float tint, out float danger, out float added, out float firm, out float dt) {
  float kind = floor(T.w + 0.01);
  // The fraction: 0.5 accent; on code, 0.25 a line the change adds and 0.75 one it removes (git's green and red).
  float fr = T.w - kind;
  float acc = step(0.375, fr) * step(fr, 0.625);
  float add = step(0.125, fr) * step(fr, 0.375);
  float del = step(0.625, fr);
  added = 0.0;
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
    // Work under way: bands of light sweep across the formed mark (or logo), each point stirring and
    // turning blue as one passes, so a long boot step never looks stuck.
    float sweep = pow(0.5 + 0.5 * sin(uTime * 2.4 - (T.x * 0.8 + T.y * 0.45) * 0.045), 10.0) * c * uStir;
    p = mix(drift, T.xy + shim * (0.9 + 2.2 * sweep), c); a = mix(a, mix(0.92, 0.78, uLight), c) * (1.0 - 0.25 * sweep) + 0.08 * sweep; s = mix(s, mix(2.3, 2.0, uLight) * mix(1.0, 1.35, isDot), c) * (1.0 + 0.3 * sweep); tint = max(acc * 0.85 * c, 0.75 * sweep); dt = isDot * c;
  } else if (kind == ${TEXT}.0) {
    // Type: still on its grid, as strong as the mark.
    p = T.xy; a = uTextAlpha; s = 1.5; tint = acc; firm = 1.0;
  } else if (kind == ${UI}.0) {
    p = T.xy + shim * 0.45; a = mix(0.8, 0.85, uLight); s = mix(1.75, 2.1, uLight); tint = acc * 0.9;
  } else if (kind == ${CODEBAR}.0) {
    // A row of round dots along each token, close enough to read as one rounded bar; written in
    // with the caret, a few px into place, left to right.
    float typed = smoothstep(T.z, T.z + 0.01, head);
    p = T.xy + vec2(-3.0 * (1.0 - typed), 0.0); a = mix(uBar.y, uBar.z, acc) * typed; s = uBar.x; tint = acc * mix(0.7, 1.0, uLight) * typed; firm = 1.0;
    // A diff's lines: a soft wash of green or red, the removed ones a little fainter.
    added = add * 0.7 * typed; danger = del * 0.62; a *= 1.0 - 0.3 * del;
  } else if (kind == ${DIFFMARK}.0) {
    // The gutter's thin stroke beside a diff's line, in its colour, drawn with the line.
    float typed = smoothstep(T.z, T.z + 0.01, head);
    p = T.xy; a = mix(0.7, 0.85, uLight) * typed; s = mix(1.7, 2.0, uLight); tint = 0.0; firm = 1.0;
    added = add * typed; danger = del * 0.85;
  } else if (kind == ${CARET}.0) {
    p = caret + T.xy; a = 0.95 * uBlink; s = mix(1.9, 2.1, uLight); tint = 1.0; firm = 1.0;
  } else if (kind == ${SCATTER}.0) {
    p = aStart.xy * uHalf; a = (0.07 + 0.15 * depth) * step(0.5, fract(aSeed.x * 3.17)); danger = 1.0; tint = 0.0;
  } else if (kind == ${FALLEN}.0) {
    // T.z: how far it fell (0 still standing, 1 on the heap): what fell is fainter and smaller.
    p = T.xy; a = mix(mix(0.62, 0.7, uLight), 0.32, T.z); s = mix(mix(2.1, 2.0, uLight), 1.6, T.z); tint = 0.0; danger = acc; firm = 1.0;
  }
}

void main() {
  float depth = 0.45 + 0.55 * aStart.z;
  float t = uTime * aSeed.y;
  vec2 drift = aStart.xy * uHalf + wander(t, aSeed.x) * 18.0 * depth * (1.0 - 0.85 * uCalm);
  vec2 pa, pb; float aa, ab, sa, sb, ta, tb, da, db, na, nb, fa, fb, ga, gb;
  place(aA, uHeadA, uCaretA, drift, depth, pa, aa, sa, ta, da, na, fa, ga);
  place(aB, uHeadB, uCaretB, drift, depth, pb, ab, sb, tb, db, nb, fb, gb);
  // Each point leaves a little later than the last, and travels on an arc.
  float m = clamp((uMix - fract(aSeed.y * 7.13) * 0.35) / 0.65, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec2 d = pb - pa;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 pos = mix(pa, pb, m) + side * sin(m * PI) * length(d) * 0.18 * (aSeed.w - 0.5);
  float alpha = mix(aa, ab, m), size = mix(sa, sb, m), tint = mix(ta, tb, m);
  if (uSwap > 0.5) {
    // To or from code, in place: what both have (the window, the caret, the field) slides to where
    // it now is; the rest goes top to bottom, line by line, shrinking as it fades, and the new comes
    // in where it lands once the old in its spot has gone. Nothing crosses the pane, and no point
    // ever shows the two at once.
    float kA = floor(aA.w + 0.01), kB = floor(aB.w + 0.01);
    bool keep = kA == kB && (kA == ${FIELD}.0 || (uSwap > 1.5 && (kA == ${UI}.0 || kA == ${CARET}.0) && length(pb - pa) < 40.0));
    if (keep) {
      float q = smoothstep(0.0, 0.5, uMix);
      pos = mix(pa, pb, q); alpha = mix(aa, ab, q); size = mix(sa, sb, q); tint = mix(ta, tb, q);
    } else {
      float ya = clamp(pa.y / (2.0 * uHalf.y), 0.0, 1.0), yb = clamp(pb.y / (2.0 * uHalf.y), 0.0, 1.0);
      float out0 = 0.5 * ya, in0 = max(out0 + 0.18, 0.18 + 0.5 * yb);
      float gone = clamp((uMix - out0) / 0.18, 0.0, 1.0), come = clamp((uMix - in0) / 0.18, 0.0, 1.0);
      pos = gone < 1.0 ? pa - vec2(4.0 * gone, 0.0) : pb;
      alpha = gone < 1.0 ? aa * (1.0 - gone) : ab * come;
      size = gone < 1.0 ? sa * (1.0 - 0.5 * gone) : sb;
      tint = gone < 1.0 ? ta : tb;
    }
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
  vAdded = mix(na, nb, m);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform vec3 uAdded;
uniform float uOpacity;
uniform float uLight;
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vAdded;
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
  gl_FragColor = vec4(mix(mix(mix(uColor, accent, vTint), uAdded, vAdded), uDanger, vDanger * 0.85), shape * vAlpha * uOpacity);
}`;

/** Seconds: a morph, an app held in the idle cycle, "Ready" held before it, a file typed out, a typed file held, the morph onto a page's outline. */
const MORPH = 1.6, HOLD_UI = 3.2, HOLD_READY = 1.4, TYPE_FILE = 9, HOLD_FILE = 1.4, MORPH_REVEAL = 0.5;

/** The changed block in an edit: four lines, starting somewhere in the file's body. */
const editStart = (variant: number) => Math.min(CODE_LINES - 5, 3 + (variant % 8));
/** How many of an edit's four lines it removes (the rest it adds, typed in under them). */
const editRemoved = (variant: number) => 1 + (variant % 2);

type Layout =
  | { kind: "boot"; word: string; logo?: string }
  | { kind: "idle"; ui: number }
  // verb: new (typed from the top), edit (the rest there, a few lines typed in as a change), open (all there).
  // rows: the real file's lines (from `first`); without them, a made-up file.
  | { kind: "code"; variant: number; file: string; verb: CodeVerb; rows?: CodeRow[]; first?: number }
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

type Path = { pts: [number, number][]; accent: number; closed?: boolean; inner?: boolean };
/**
 * Points at one even spacing along polylines, no jitter: a line's ends included (an `inner` one's
 * left out, where it meets another line), a closed one's start only once. About `n` in all: [x, y, accent].
 */
function evenPaths(paths: Path[], n: number): [number, number, number][] {
  const lens = paths.map((p) => p.pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - p.pts[i][0], q[1] - p.pts[i][1]), 0));
  const total = lens.reduce((a, l) => a + l, 0);
  if (!total || n < 1) return [];
  const step = total / n;
  const out: [number, number, number][] = [];
  paths.forEach((p, k) => {
    const m = Math.max(1, Math.round(lens[k] / step));
    const from = p.inner ? 1 : 0, to = p.closed || p.inner ? m - 1 : m;
    let seg = 0, segStart = 0;
    for (let i = from; i <= to; i++) {
      const d = (i / m) * lens[k];
      let segLen = Math.hypot(p.pts[seg + 1][0] - p.pts[seg][0], p.pts[seg + 1][1] - p.pts[seg][1]);
      while (d > segStart + segLen && seg < p.pts.length - 2) { segStart += segLen; seg++; segLen = Math.hypot(p.pts[seg + 1][0] - p.pts[seg][0], p.pts[seg + 1][1] - p.pts[seg][1]); }
      const f = segLen ? Math.min(1, (d - segStart) / segLen) : 0, a = p.pts[seg], b = p.pts[seg + 1];
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, p.accent]);
    }
  });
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
    const into = rand() * step;
    let seg = 0, segLen = 0;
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

/** `n` points inside a 24-unit SVG path (a stack's logo), centred, in units of its size, y down. */
function logoPoints(path: string, n: number, rand: () => number): Float32Array {
  const G = 160;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = G;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(G / 24, G / 24);
  ctx.fill(new Path2D(path));
  const data = ctx.getImageData(0, 0, G, G).data;
  const inside: number[] = [];
  for (let i = 0; i < G * G; i++) if (data[i * 4 + 3] > 128) inside.push(i);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const at = inside.length ? inside[Math.floor(rand() * inside.length)] : 0;
    out[i * 2] = ((at % G) + rand()) / G - 0.5;
    out[i * 2 + 1] = (Math.floor(at / G) + rand()) / G - 0.5;
  }
  return out;
}

/** onRevoke: another pane's scene took the renderer (paneGl.ts); this one draws no more and should be made again when it shows.
 *  onIdle: an idle app starts to form (its index in the box's set of examples, and seconds until the next), so the DOM can name it. */
export function createPaneField(container: HTMLElement, opts: { count: number; still: boolean; mode: PaneMode | null; onRevoke?: () => void; onIdle?: (ui: number, seconds: number) => void }): PaneField {
  let alive = true, revoked = false;
  const lease = borrowRenderer(container, () => { revoked = true; alive = false; pause(); opts.onRevoke?.(); }, "pane");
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
    uPointer: { value: [0, 0] as [number, number] }, uPointerOn: { value: 0 }, uTextAlpha: { value: 0.6 }, uCalm: { value: 0 }, uSwap: { value: 0 }, uLight: { value: 0 }, uStir: { value: opts.still ? 0 : 1 },
    uBar: { value: [3, 0.4, 0.7] as [number, number, number] },
    uColor: { value: new Color(0x222222) }, uAccent: { value: new Color(0x3b6ff5) }, uDanger: { value: new Color(0xd04030) }, uAdded: { value: new Color(0x2e9a5a) },
    uOpacity: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  const terminal = createPaneTerminal(uniforms, { text: textPoints, frame: (b, n) => evenPaths([{ pts: roundedPath(b), accent: 0, closed: true }], n) });
  scene.add(terminal.points);

  // --- layouts --------------------------------------------------------------------------
  let w = 0, h = 0, visible = true;
  let boxes: PaneLayout = {};
  const markAt = () => boxes.mark ?? [w / 2, h * 0.4, Math.min(w, h) * 0.09];
  const pic = (): Box => boxes.box ?? { x: w * 0.15, y: h * 0.2, w: w * 0.7, h: w * 0.7 * 0.62 };
  const toBox = (b: Box, sx: number, sy: number, vh = 620): [number, number] => [b.x + (sx / 1000) * b.w, b.y + (sy / vh) * b.h];
  const uiSet = () => UI_SETS[boxes.uis ?? "web"];
  /** Each code layout's lines in CSS px, for the caret. */
  let linesA: { y: number; x0: number; x1: number }[] = [], linesB: typeof linesA = [];
  /** The page the reveal outlines, and its version (a new one is a new layout). */
  let outline: Outline | null = null, outlineV = 0;
  /** How far points scatter off a stroke: less on light, where ink shows every stray. */
  let jitter = 1, light = false;

  // The lines in the file last built (0 for anything but code), and in the one showing (layoutB).
  let builtTotal = 0, totalB = 0;
  /** The gutter's numbers: as many lines as have started typing, or the whole file once it's there. */
  const syncGutter = () => setGutterLines(layoutB?.kind !== "code" ? 0 : layoutB.verb === "new" ? Math.min(totalB, Math.ceil(uniforms.uHeadB.value * totalB - 1e-6)) : totalB, layoutB?.kind === "code" ? layoutB.first ?? 1 : 1);
  function build(l: Layout, into: Float32Array) {
    builtTotal = 0;
    into.fill(0); // FIELD everywhere to begin with
    MathUtils.seededRandom(0x5eed);
    /** accent: 1 the accent; on code, ADDED or REMOVED a diff's line. */
    const put = (i: number, x: number, y: number, z: number, kind: number, accent = 0) => into.set([x, y, z, kind + accent * 0.5], i * 4);
    const fillText = (pts: [number, number][]) => pts.slice(0, NT).forEach(([x, y], i) => put(i, x, y, 0, TEXT));
    /** The picture block, sorted top to bottom and left to right, so a morph moves each point a short way. */
    const fillPic = (pts: [number, number, number, number, number][]) => {
      pts.sort((p, q) => Math.floor(p[1] / 28) - Math.floor(q[1] / 28) || p[0] - q[0]);
      pts.slice(0, NS).forEach(([x, y, z, kind, accent], i) => put(NT + i, x, y, z, kind, accent));
    };
    /**
     * The mark come apart: it cracks down the middle, the right half leaning off, and the top of
     * the arch falls into a heap at its feet, the dot rolled off to the side in red. The morph from
     * the boot mark (paneField's arcs) is the fall itself; then it stays still.
     */
    const fillFallen = () => {
      const [cx, cy, r] = markAt();
      // markPoint's feet are 1.18 below the centre, its crown 0.94 above, its legs 0.82 either side.
      const floor = cy + r * 1.2;
      fillPic(Array.from({ length: NS }, () => {
        const [mx, my, dot] = markPoint(rand);
        if (dot) {
          // The dot, rolled off the right foot onto the ground.
          const a = rand() * 2 * Math.PI, d = Math.sqrt(rand()) * r * 0.13;
          return [cx + r * 1.32 + Math.cos(a) * d, floor - r * 0.12 + Math.sin(a) * d * 0.9, 0, FALLEN, 1];
        }
        let x = cx + mx * r, y = cy - my * r;
        // Higher points fall more often: the crown of the arch, most of all near the crack.
        const height = (floor - y) / (r * 2.15), nearCrack = 1 - Math.min(1, Math.abs(mx) / 0.55);
        if (rand() < Math.pow(height, 1.6) * (0.55 + 0.4 * nearCrack)) {
          // Onto the heap: a low mound around the crack, wider than tall.
          const spread = (rand() + rand() + rand() - 1.5) / 1.5;
          const hx = cx + spread * r * 0.95, hy = floor - Math.pow(rand(), 2.2) * r * 0.26 * (1 - Math.abs(spread) * 0.7);
          return [hx, hy, 1, FALLEN, rand() < 0.06 ? 1 : 0];
        }
        // What stands: the right half leans away from the crack, pivoting on its foot.
        if (mx > 0.02) {
          const px = x - (cx + r * 0.82), py = y - floor, t = 0.2;
          x = cx + r * 0.82 + px * Math.cos(t) - py * Math.sin(t) + r * 0.06;
          y = floor + px * Math.sin(t) + py * Math.cos(t);
        }
        return [x, y, 0, FALLEN, 0];
      }));
      // The rest of the points: the field, barely there.
      for (let i = 0; i < NT; i++) put(i, 0, 0, 0, SCATTER);
    };
    let lines: typeof linesA = [];
    if (l.kind === "failed") {
      if (boxes.mark) fillFallen();
      else for (let i = 0; i < N; i++) put(i, 0, 0, 0, SCATTER);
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
      if (l.logo) {
        // The stack's logo, over the mark's spot and about its size, a few points glinting.
        const pts = logoPoints(l.logo, NS, rand), s = r * 2.3;
        fillPic(Array.from({ length: NS }, (_, i) => [cx + pts[i * 2] * s, cy + pts[i * 2 + 1] * s, Math.pow(rand(), 0.85) * 0.92 + 0.04, MARK, rand() < 0.05 && jitter === 1 ? 1 : 0]));
      } else fillPic(Array.from({ length: NS }, () => {
        const [mx, my, dot] = markPoint(rand);
        // On dark a few arch points glint blue too; on light the blue stays on the dot (same rand() calls either way).
        return [cx + mx * r, cy - my * r, Math.pow(rand(), 0.85) * 0.92 + 0.04 + (dot ? 2 : 0), MARK, dot || (rand() < 0.05 && jitter === 1) ? 1 : 0];
      }));
    } else if (l.kind === "idle") {
      const b = pic(), set = uiSet(), ui = set.uis[l.ui % set.uis.length];
      // Named in points under it when the DOM leaves a caption box; otherwise the DOM names it (onIdle) and the words' points join the field.
      const cb = boxes.caption;
      if (cb) fillText(textPoints(ui.name, { x: cb.x + cb.w / 2, y: cb.y + cb.h / 2, px: cb.h * 0.72, align: "center" }, NT, rand));
      else for (let i = 0; i < NT; i++) put(i, 0, 0, 0, SCATTER);
      fillPic(strokePoints(ui.svg, NS, rand, jitter).map(([sx, sy, accent]) => [...toBox(b, sx, sy, 1000 * set.aspect), 0, UI, accent]));
    } else {
      // An editor: a window with the file's tab, a gutter of line numbers, and the code, coloured
      // as git colours a diff. New: every line added (green), typed from the top. Edit: the file is
      // there, a line or two removed (red) and the lines replacing them typed in under. Open: plain.
      const rows = l.rows?.length ? l.rows : l.rows ? [{ text: "", diff: 1 as const }] : null;
      const b = pic(), page = code(l.variant, rows?.map((row) => row.text));
      builtTotal = page.lines.length;
      const all = page.lines.map((ln) => { const [x0, y] = toBox(b, ln.x0, ln.y); return { y, x0, x1: toBox(b, ln.x1, ln.y)[0] }; });
      // Each line's colour, and the lines typed in (a0 up to a1): a real file's own, or a made-up edit's four lines.
      // With nothing typed in, the caret rests after the last change (or at the end).
      let diff: (line: number) => number, a0 = 0, a1 = 0, rest = all.length - 1;
      if (rows) {
        diff = (line) => [0, ADDED, REMOVED][rows[line]?.diff ?? 0];
        const added = rows.flatMap((row, i) => (row.diff === 1 ? [i] : []));
        if (added.length) { a0 = added[0]; a1 = added[added.length - 1] + 1; }
        const cut = rows.findLastIndex((row) => row.diff === 2);
        if (cut >= 0) rest = cut;
      } else {
        const s0 = editStart(l.variant), r = editRemoved(l.variant);
        diff = (line) => l.verb === "new" ? ADDED : l.verb === "edit" && line >= s0 && line < s0 + 4 ? (line < s0 + r ? REMOVED : ADDED) : 0;
        if (l.verb === "new") a1 = CODE_LINES;
        else if (l.verb === "edit") { a0 = s0 + r; a1 = s0 + 4; }
      }
      // When a line's typing starts (0..1 of the head), or before it (there from the start).
      const typedAt = (line: number, f: number) => line >= a0 && line < a1 ? (line - a0 + f) / (a1 - a0) : -0.02;
      // The caret goes where the typing is: the lines typed in, or after the last change (or the end).
      lines = a1 > a0 ? all.slice(a0, a1) : all.slice(rest, rest + 1);
      const namePx = Math.max(12, b.h * 0.04);
      const [nx, ny] = toBox(b, 44, CODE.nameY);
      const name = textPoints(l.file, { x: nx, y: ny, px: namePx, align: "left" }, Math.round(NT * 0.6), rand);
      const nameEnd = name.reduce((m, p) => Math.max(m, p[0]), nx);
      // The line numbers are DOM text (CodeGutter.tsx): at this size, points smudge them.
      let t = 0;
      name.slice(0, NT).forEach(([x, y]) => put(t++, x, y, 0, TEXT));

      // The window: its frame; the tab bar's line, rising into the open tab (round top corners, no
      // line under it) and on to the far side; the gutter's edge; and an edit's mark. Evenly spaced.
      const px = (sx: number, sy: number) => toBox(b, sx, sy);
      const tabR = Math.min(1000, (nameEnd - b.x) / b.w * 1000 + 28);
      const [l0, barY] = px(0, 84), [tl, tabTop] = px(16, 22), [tr] = px(tabR, 22), [rEnd] = px(1000, 84);
      const rt = Math.min(8, (barY - tabTop) / 2, (tr - tl) / 2);
      const arc = (cx: number, cy: number, a0: number): [number, number][] => Array.from({ length: 6 }, (_, i) => { const a = a0 + (i / 5) * (Math.PI / 2); return [cx + Math.cos(a) * rt, cy + Math.sin(a) * rt]; });
      const paths: Path[] = [
        { pts: roundedPath({ x: b.x, y: b.y, w: b.w, h: b.h, r: Math.min(14, b.h * 0.03) }), accent: 0, closed: true },
        { pts: [[l0, barY], [tl, barY], ...arc(tl + rt, tabTop + rt, Math.PI), ...arc(tr - rt, tabTop + rt, -Math.PI / 2), [tr, barY], [rEnd, barY]], accent: 0, inner: true },
        { pts: [px(58, 96), px(58, 600)], accent: 0 },
      ];
      const chromeLen = paths.reduce((a, p) => a + p.pts.slice(1).reduce((q, v, i) => q + Math.hypot(v[0] - p.pts[i][0], v[1] - p.pts[i][1]), 0), 0);
      // The chrome takes the words' spare points, then the picture's from its end, so from one file to the next each keeps its place.
      const NC = 12, textFree = NT - t;
      const fromPic = Math.max(0, Math.min(Math.round(NS * 0.5), Math.ceil(chromeLen / 2.6) - textFree));
      const chrome = evenPaths(paths, textFree + fromPic);
      chrome.forEach(([x, y, accent], i) => {
        if (i < textFree) put(t + i, x, y, 0, UI, accent);
        else if (i - textFree < fromPic) put(NT + NS - 1 - (i - textFree), x, y, 0, UI, accent);
      });

      // The code: each token a row of round dots, as wide as its bar, at one spacing for the whole file.
      const barH = (CODE.bar / 620) * b.h, dot = Math.max(2.2, barH * 0.82);
      const toks = page.tokens.map((k) => ({ ...k, x0: toBox(b, k.x0, k.y)[0], x1: toBox(b, k.x1, k.y)[0], y: toBox(b, k.x0, k.y)[1] }));
      // Each line of the diff: a short stroke in the gutter, in its colour, drawn as the line is typed.
      const STUB = 9, stubs = all.flatMap((_, i) => (diff(i) ? [i] : []));
      const room = NS - NC - fromPic - stubs.length * STUB;
      const span = toks.reduce((a, k) => a + Math.max(0, k.x1 - k.x0 - dot), 0);
      const gap = Math.max(dot * 0.3, span / Math.max(1, room - toks.length));
      // Strength for the dots' overlap, so a bar is as strong as one mark of ink (light) or glow (dark).
      const over = dot / gap;
      uniforms.uBar.value = light
        ? [dot, 1 - Math.pow(1 - 0.55, 1 / over), 1 - Math.pow(1 - 0.92, 1 / over)]
        : [dot, Math.min(0.86, 0.42 / over), Math.min(0.9, 0.8 / over)];
      let c = NT;
      for (const k of toks) {
        const len = Math.max(0, k.x1 - k.x0 - dot), steps = Math.max(0, Math.round(len / gap)), ln = all[k.line];
        for (let i = 0; i <= steps && c < NT + room; i++) {
          const x = k.x0 + dot / 2 + (steps ? (len * i) / steps : len / 2);
          const f = ln.x1 > ln.x0 ? Math.min(1, Math.max(0, (x - ln.x0) / (ln.x1 - ln.x0))) : 0;
          // On a diff's line the diff's colour; elsewhere keywords and strings take the accent.
          put(c++, x, k.y, typedAt(k.line, f), CODEBAR, diff(k.line) || (k.accent ? 1 : 0));
        }
      }
      for (const i of stubs) {
        const [sx, sy] = px(64, page.lines[i].y), h = (CODE.step / 620) * b.h * 0.7;
        for (let j = 0; j < STUB; j++) put(c++, sx, sy + (j / (STUB - 1) - 0.5) * h, typedAt(i, 0), DIFFMARK, diff(i));
      }
      // The caret: a short upright line of dots.
      const caretH = barH * 1.5;
      for (let i = 0; i < NC; i++) put(c++, 0, (i / (NC - 1) - 0.5) * caretH, 0, CARET, 1);
    }
    return lines;
  }

  let layoutA: Layout | null = null, layoutB: Layout | null = null, pending: Layout | null = null;
  let held = 0; // seconds the next layout has been fully in place
  const upload = () => { aA.needsUpdate = true; aB.needsUpdate = true; };
  const tellIdle = () => { if (layoutB?.kind === "idle") opts.onIdle?.(layoutB.ui % uiSet().uis.length, opts.still ? 0 : MORPH + HOLD_UI); };
  /** Morph to `l` (after the morph in hand, if there is one; the latest wish wins). */
  function want(l: Layout) {
    if (same(l, pending) || (!pending && same(l, layoutB))) return;
    pending = l;
    if (opts.still || !layoutB) {
      // Nothing to morph from (or no motion): the layout, at once.
      layoutA = layoutB = l; pending = null;
      linesA = linesB = build(l, B); totalB = builtTotal; A.set(B);
      uniforms.uMix.value = 1; uniforms.uHeadA.value = uniforms.uHeadB.value = opts.still ? 1 : 0; syncGutter();
      upload(); held = 0; wake(); tellIdle();
      return;
    }
    if (uniforms.uMix.value >= 1) advance();
    wake();
  }
  function advance() {
    if (!pending) return;
    A.set(B); layoutA = layoutB; linesA = linesB;
    uniforms.uHeadA.value = uniforms.uHeadB.value; uniforms.uCaretA.value = [...uniforms.uCaretB.value];
    // To or from code (not the reveal, which settles on the page's own shape): in place, never a flight.
    uniforms.uSwap.value = layoutA?.kind === "code" && pending.kind === "code" ? 2
      : (layoutA?.kind === "code" || pending.kind === "code") && layoutA?.kind !== "outline" && pending.kind !== "outline" ? 1 : 0;
    linesB = build(pending, B); totalB = builtTotal; layoutB = pending; pending = null;
    uniforms.uHeadB.value = 0;
    uniforms.uMix.value = 0;
    held = 0;
    upload();
    tellIdle();
  }
  /** The DOM moved or the pane resized: both layouts again, where they now are. */
  function relayout() {
    if (layoutA) linesA = build(layoutA, A);
    if (layoutB) { linesB = build(layoutB, B); totalB = builtTotal; }
    if (opts.still && layoutB) A.set(B);
    upload(); wake();
  }

  // --- the states -------------------------------------------------------------------------
  let mode: PaneMode | null = null, last: PaneMode | null = null;
  let bootGoal = 0, word = "Starting", fileN = 0, variant = 0, burst = 0;
  let logo: string | null = null;
  const bootLayout = (w: string): Layout => (logo ? { kind: "boot", word: w, logo } : { kind: "boot", word: w });
  let pointerGoal = 0;
  const caretAt = (lines: typeof linesA, head: number): [number, number] => {
    if (!lines.length) return [0, 0];
    const p = Math.min(0.9999, head) * lines.length, i = Math.floor(p), ln = lines[i];
    return [ln.x0 + (p - i) * (ln.x1 - ln.x0) + 3, ln.y];
  };
  const nextFile = () => FILES[++fileN % FILES.length];
  /** The agent's file, as it really is (setCode). */
  let real: CodePage | null = null;
  const codeLayout = (p: CodePage): Layout => ({ kind: "code", variant: ++variant, file: p.file, verb: p.verb, rows: p.rows, first: p.first });
  function enter(next: PaneMode | null) {
    if (next === "boot") want(bootLayout(word));
    else if (next === "idle") want(last === "boot" ? bootLayout("Ready") : { kind: "idle", ui: 0 });
    else if (next === "working") want(layoutB?.kind === "code" ? layoutB : real ? codeLayout(real) : { kind: "code", variant, file: FILES[fileN % FILES.length], verb: "new" });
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
  const view = () => (container.ownerDocument.defaultView ?? window);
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
    // The idle reel runs for as long as the pane is open: 30 fps there is plenty and half the work.
    if (acc < (mode === "idle" ? 1 / 31 : 1 / 62)) return;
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
      // A real file stays until the agent moves on; a made-up one gives way to the next.
      if (mode === "working" && !layoutB.rows && U.uHeadB.value >= 1 && held > HOLD_FILE && !pending) want({ kind: "code", variant: ++variant, file: nextFile(), verb: "new" });
      U.uCaretB.value = caretAt(linesB, U.uHeadB.value);
      const typing = U.uHeadB.value < 1 && U.uMix.value > 0.5;
      U.uBlink.value = typing || Math.sin(U.uTime.value * 6) > -0.2 ? 1 : 0.12;
    }
    syncGutter();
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
      // The examples belong to the box that names them: a box without data-uis is the web's.
      if (l.box) next.uis = l.uis;
      if (JSON.stringify(next) === JSON.stringify(boxes)) return;
      const setChanged = next.uis !== boxes.uis;
      boxes = next;
      relayout();
      if (setChanged) tellIdle();
    },
    setBoot(p, next) {
      bootGoal = Math.max(bootGoal, Math.min(1, p));
      if (next !== word) { word = next; if (mode === "boot") want(bootLayout(word)); }
      if (opts.still) wake();
    },
    setLogo(path) {
      const next = path || null;
      if (next === logo) return;
      logo = next;
      if (mode === "boot") want(bootLayout(word));
      if (opts.still) wake();
    },
    setActivity(activity) {
      if (activity) burst = 1;
    },
    setCode(page) {
      // None (a new turn, or a read in flight): the page showing stays, but isn't brought back.
      if (!page) { real = null; return; }
      if (page.key === real?.key) return;
      real = page;
      if (mode === "working") want(codeLayout(page));
    },
    setOutline(o) {
      if (o === outline) return;
      outline = o;
      outlineV++;
      if (mode === "reveal") want({ kind: "outline", v: outlineV });
    },
    setColors(fg, accent, danger, dark, ok) {
      uniforms.uColor.value.copy(cssColor(fg, !dark));
      uniforms.uAccent.value.copy(cssColor(accent, !dark));
      uniforms.uDanger.value.copy(cssColor(danger, !dark));
      if (ok) uniforms.uAdded.value.copy(cssColor(ok, !dark));
      // On dark, overlapping points add up to light; on light, they layer as ink.
      material.blending = dark ? AdditiveBlending : NormalBlending;
      terminal.setBlending(material.blending);
      uniforms.uTextAlpha.value = dark ? 0.6 : 0.8;
      uniforms.uLight.value = dark ? 0 : 1;
      material.needsUpdate = true;
      const nextJitter = dark ? 1 : 0.35;
      if (nextJitter !== jitter || light === dark) { jitter = nextJitter; light = !dark; relayout(); }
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
