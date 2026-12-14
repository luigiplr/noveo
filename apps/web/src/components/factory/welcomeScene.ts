// The welcome's pictures (WelcomeDialog.tsx): one three.js renderer and canvas for all three
// steps, each step a group that fades in as the last fades out.
//   1. A prompt is typed as words of light into a chat bubble, sent, then breaks into
//      particles that fly over and assemble into an app window.
//   2. A glowing wireframe browser tab with a Linux machine inside, code typing out on its
//      screen (everything runs in the tab); loose particles bounce off the tab and never get out.
//   3. The mark in points, with provider tiles round it; every few seconds (or on hover) one
//      lights up and a stream of particles curves from it into the mark, which ripples.
//   4. The terms: a page of points gathers line by line while a band of light reads down it;
//      agreeing lifts a share of its points into a seal with a check, which pulses once.
//   5. Connect: step 3's mark, without the tiles; a stream rises into it on sign-in.
//   6. An invite (InviteWelcome.tsx): the app being worked on, gathered from points, with each
//      person here as a comet of light in their own colour, drifting over it as cursors do.
//   7. "What are we building today?": the chosen stack's logo in points (stackScene.ts's layer, drawn
//      by this renderer), moving into the next logo as the choice changes.
// Imported only when the welcome opens (it pulls in three). DPR capped at 2, paused while the
// canvas is off screen or the tab hidden, one still frame with reduced motion.
import { createStackLayer, type StackLayer } from "./stackScene";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineBasicMaterial,
  Line,
  MathUtils,
  Mesh,
  NormalBlending,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Shape,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type Material,
  type Object3D,
} from "three";
import { MeshSurfaceSampler } from "three/examples/jsm/math/MeshSurfaceSampler.js";
import { SVGLoader, type StrokeStyle } from "three/examples/jsm/loaders/SVGLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MARKS } from "./providerMarks";

/** What a mesh, line or points object adds to Object3D: read off any node of the scene. */
type Drawn = Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };

export type WelcomeScene = {
  /** 0..4: 3 is the terms' page; 4 keeps step 3's mark, without the tiles round it. */
  setStep(i: number): void;
  /** Step 4 (the terms): whether they are agreed to (the page's seal forms, or comes apart). */
  setAccepted(on: boolean): void;
  /** Step 5: a source was just connected; a stream rises into the mark. */
  connect(): void;
  /** Step 5: whether a source is in use (the mark keeps a soft tint). */
  setConnected(on: boolean): void;
  /** Step 7 (scene step 6): the stack whose logo shows; the first call makes the picture. */
  setStack(mark: { path: string; hex: string }, place?: { scale: number; center: number }): void;
  /** Step 6: the colours of the people here, you included once you've a name (at most four). */
  setPeople(colors: string[]): void;
  /** CSS colours for the current theme. */
  setColors(fg: string, accent: string, dark: boolean): void;
  dispose(): void;
};

const mark = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** Step 3's possible tiles, by Settings preset id ("custom": any OpenAI-compatible server). */
const TILES: Array<{ id: string; name: string; svg: string }> = [
  { id: "chatgpt", name: "ChatGPT", svg: mark(MARKS.openai) },
  { id: "openai", name: "OpenAI", svg: mark(MARKS.openai) },
  { id: "anthropic", name: "Anthropic", svg: mark(MARKS.anthropic) },
  { id: "moonshot", name: "Kimi", svg: mark(MARKS.kimi) },
  {
    id: "custom",
    name: "Any API",
    svg: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3v4M15 3v4M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0zM12 16v5"/></svg>`,
  },
];

function toColor(css: string, out = new Color()) {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const px = c.getImageData(0, 0, 1, 1).data;
  const r = px[0]!, g = px[1]!, b = px[2]!;
  return out.setRGB(r / 255, g / 255, b / 255, "srgb");
}

// Seeded, so the pictures are the same on every visit.
MathUtils.seededRandom(0x5eed);
const rand = () => MathUtils.seededRandom();
const smooth = (a: number, b: number, x: number) => MathUtils.smoothstep(x, a, b);

type P2 = [number, number];
/** Seconds to type a word, per unit of its width (the shader, the caret and the layout share it). */
const TYPE_PER_W = 0.36;
/** A rounded rectangle as a three.js Shape: getPointAt() is uniform by length. */
function roundRect(cx: number, cy: number, w: number, h: number, r: number): Shape {
  const x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2;
  const s = new Shape().moveTo(x0 + r, y0);
  s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  s.closePath();
  return s;
}
const poly = (pts: P2[]) => new Path(pts.map(([x, y]) => new Vector2(x, y)));
const rect = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
/** A point on a path, uniform by length. */
const at = (p: Path, u = rand()): P2 => { const v = p.getPointAt(u); return [v.x, v.y]; };
/**
 * Points over a line of text's ink in the UI's mono font (the browser draws it), left-aligned at
 * (x, y) in scene units, `h` units tall; `keep` thins the ink to about that share. Each point
 * comes with how far along the line it sits (0..1), for typing it out.
 */
function textDots(text: string, x: number, y: number, h: number, keep: number, rand: () => number): Array<[number, number, number]> {
  const px = 40, c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!c) return [];
  const font = `500 ${px}px "Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, monospace`;
  c.font = font;
  const w = Math.ceil(c.measureText(text).width) + 4, hh = Math.ceil(px * 1.4);
  c.canvas.width = w; c.canvas.height = hh;
  c.font = font; c.textBaseline = "middle"; c.fillStyle = "#000";
  c.fillText(text, 2, hh / 2);
  const data = c.getImageData(0, 0, w, hh).data, k = h / px, out: Array<[number, number, number]> = [];
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! < 110 || rand() > keep) continue;
    const p = (i - 3) / 4, cx = p % w, cy = Math.floor(p / w);
    out.push([x + cx * k, y - (cy - hh / 2) * k, cx / w]);
  }
  return out;
}

/** Hairlines along paths, sharing one material. */
function lines(paths: Path[], material: LineBasicMaterial): Group {
  const g = new Group();
  for (const p of paths) g.add(new Line(new BufferGeometry().setFromPoints(p.getSpacedPoints(120)), material));
  return g;
}

/** The mark from its SVG (the favicon's), as a mesh to sample points from. */
function markMesh(radius: number): Mesh {
  const svg = new SVGLoader().parse(
    // The dot as a ring of r 2.5 stroked 5 wide: a filled disc of r 5 that pointsToStroke can mesh.
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="#000" stroke-width="5" stroke-linecap="round"/><circle cx="52" cy="16" r="2.5" fill="none" stroke="#000" stroke-width="5"/></svg>`,
  );
  const parts = svg.paths.flatMap((p) => p.subPaths.map((sp) => SVGLoader.pointsToStroke(sp.getPoints(), p.userData.style as StrokeStyle)).filter(Boolean));
  const geo = mergeGeometries(parts);
  geo.translate(-32, -32, 0).scale(radius / 17, -radius / 17, 1);
  for (const g of parts) g.dispose();
  return new Mesh(geo);
}

const SOFT_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uOpacity;
varying float vTint;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.08, 0.5, r); // edges in order: reversed ones are undefined in GLSL
  float core = 1.0 - smoothstep(0.0, 0.22, r);
  vec3 c = mix(uColor, uAccent, vTint);
  gl_FragColor = vec4(c + core * 0.25 * vTint, a * vAlpha * uOpacity);
  if (gl_FragColor.a < 0.004) discard;
}`;

// Step 1: every particle has a place in the prompt (aA) and in the app window (aB).
const FLOW_VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform float uPhase;   // seconds into this prompt's cycle
uniform float uLaunch;  // when it is sent and breaks up
uniform float uLift;    // the bubble's lift as it is sent
uniform float uStill;   // reduced motion: the bubble and the built app at once
uniform vec4 uWords[14]; // each word: x, y, width, when typing it starts
uniform float uCum[14];  // where each word ends along the text's points (0..1)
uniform int uN;
attribute vec2 aText;   // x: 1 for a point of the typed words, y: where along them (0..1)
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aSeed;
attribute float aTint;
varying float vTint;
varying float vAlpha;
void main() {
  float t = uPhase;
  vec3 a = aA;
  float typed = 1.0, shim = 0.0;
  if (aText.x > 0.5) {
    // Which word this point belongs to, and where along it.
    int wi = 0;
    float c0 = 0.0;
    for (int j = 0; j < 14; j++) {
      if (j >= uN) break;
      wi = j;
      if (aText.y < uCum[j]) break;
      c0 = uCum[j];
    }
    vec4 wd = uWords[wi];
    float f = clamp((aText.y - c0) / max(uCum[wi] - c0, 1e-4), 0.0, 1.0);
    a.x = wd.x + f * wd.z;
    a.y = wd.y + (aSeed.w - 0.5) * 0.05;
    float dur = wd.z * ${TYPE_PER_W.toFixed(3)};
    float grow = clamp((t - wd.w) / dur, 0.0, 1.0);
    typed = smoothstep(f - 0.06, f, grow) * step(1e-4, grow); // nothing of a word before its first key
    float landed = t - (wd.w + dur);
    shim = step(0.0, landed) * exp(-landed * 5.0);
    a.y += shim * sin(aSeed.y * 40.0 + t * 30.0) * 0.012;
  }
  a.y += uLift;
  float d = aSeed.x * 0.8;
  float k = smoothstep(uLaunch + d, uLaunch + 1.4 + d, t);
  if (uStill > 0.5) k = step(0.42, aSeed.x) * (1.0 - aText.x);
  float arc = sin(k * 3.14159);
  vec3 p = mix(a, aB, k);
  p.y += arc * (0.25 + aSeed.y * 0.55);
  p.z += arc * (aSeed.z - 0.4) * 1.8;
  p.x += arc * sin(uTime * 2.3 + aSeed.w * 40.0) * 0.09;
  p.xy += vec2(sin(uTime * 1.3 + aSeed.w * 21.0), cos(uTime * 1.1 + aSeed.y * 17.0)) * 0.006;
  float life = smoothstep(0.0, 0.4, t) * (1.0 - smoothstep(uLaunch + 4.3, uLaunch + 4.9, t));
  if (uStill > 0.5) life = 1.0;
  vAlpha = life * typed * (0.5 + 0.5 * aSeed.z) * (1.0 + arc * 0.4 + shim * 0.6);
  vTint = max(max(arc, aTint * k), aText.x * (1.0 - k) * (0.22 + shim * 0.7));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (0.65 + 0.7 * aSeed.y) * (1.0 + arc * 0.8) * (6.0 / -mv.z);
}`;

// Step 2: points along the tab's frame, with a band of light running round it.
const EDGE_VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uSize;
attribute float aS;
attribute float aJit;
varying float vTint;
varying float vAlpha;
void main() {
  float band = fract(aS - uTime * 0.12);
  float glow = exp(-pow(min(band, 1.0 - band) * 9.0, 2.0));
  vTint = glow;
  vAlpha = 0.22 + 0.78 * glow;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (0.8 + aJit * 0.5 + glow * 1.6) * (6.0 / -mv.z);
}`;

// Plain soft points: per-point alpha and tint.
const DOT_VERT = /* glsl */ `
uniform float uDpr;
uniform float uSize;
attribute float aAlpha;
attribute float aTint;
varying float vTint;
varying float vAlpha;
void main() {
  vTint = aTint;
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (6.0 / -mv.z);
}`;

// Step 3's mark: points that ripple out from where the stream lands (uHit, uRip seconds ago).
const MARK_VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform float uRip;
uniform vec2 uHit;
uniform float uConn;
attribute vec4 aSeed;
attribute float aDot;  // 1 on the mark's dot: blue, as in the logo
varying float vTint;
varying float vAlpha;
void main() {
  vec3 p = position;
  p.xy += vec2(sin(uTime * 1.2 + aSeed.y * 30.0), cos(uTime * 1.0 + aSeed.z * 30.0)) * 0.006;
  float d = distance(p.xy, uHit);
  float on = step(0.0, uRip);
  float wave = on * exp(-pow((d - uRip * 2.1) * 4.5, 2.0)) * exp(-uRip * 1.5);
  vec2 dir = normalize(p.xy - uHit + 1e-4);
  p.xy += dir * wave * 0.06;
  p.z += wave * 0.3 * (aSeed.x - 0.35);
  float settle = on * exp(-uRip * 1.2) * min(1.0, uRip * 6.0);
  vTint = max(aDot * 0.95, clamp(wave * 1.3 + settle * 0.3 * aSeed.w + uConn * 0.32 * aSeed.w, 0.0, 1.0));
  vAlpha = 0.5 + 0.5 * aSeed.z + wave * 0.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (0.7 + 0.6 * aSeed.y) * (1.0 + wave * 0.9) * (6.0 / -mv.z);
}`;

// Step 3's stream: one burst per activation, each particle leaving the tile a little later
// than the last and flying a quadratic curve (uP0 → uP1 → uP2) into the ring.
const STREAM_VERT = /* glsl */ `
uniform float uSince;
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
attribute vec4 aSeed;
varying float vTint;
varying float vAlpha;
void main() {
  float ph = (uSince - aSeed.x * 0.75) / (0.55 + aSeed.y * 0.25);
  float live = step(0.0, ph) * step(ph, 1.0);
  ph = clamp(ph, 0.0, 1.0);
  float e = ph * ph * (3.0 - 2.0 * ph);
  vec3 p = mix(mix(uP0, uP1, e), mix(uP1, uP2, e), e);
  float spread = (1.0 - e) * 0.13 + 0.01;
  p += vec3(sin(aSeed.z * 6.283 + uTime * 3.1), cos(aSeed.w * 6.283 + uTime * 2.7), sin(aSeed.y * 9.0)) * spread;
  vTint = 1.0;
  vAlpha = live * pow(sin(ph * 3.14159), 0.6) * (0.45 + 0.55 * aSeed.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (0.6 + 0.9 * (1.0 - e)) * (0.7 + 0.6 * aSeed.z) * (6.0 / -mv.z);
}`;

const HALO_FRAG = /* glsl */ `
uniform vec3 uAccent;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - r), 2.2);
  gl_FragColor = vec4(uAccent, a * uOpacity);
}`;
// Step 4: each point has a scattered start (aA), a place on the page (aB) and, for a share
// of the text's points, a place in the seal (aC). uForm: seconds since the step showed.
const TERMS_VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform float uForm;
uniform float uAccept;  // 0..1, eased
uniform float uSince;   // seconds since the seal formed (its pulse)
uniform float uStill;
attribute vec3 aA;
attribute vec3 aB;
attribute vec3 aC;
attribute vec4 aSeed;   // x: reading order (0..1), y, z, w: random
attribute float aKind;  // 0: the page's edge, 1: a line of text, 2: text that joins the seal
varying float vTint;
varying float vAlpha;
void main() {
  // The page gathers in reading order: edge first, then each line from its left.
  float d = aKind < 0.5 ? aSeed.x * 0.5 : 0.35 + aSeed.x * 1.25;
  float k = uStill > 0.5 ? 1.0 : smoothstep(d, d + 0.75, uForm);
  float arc = sin(k * 3.14159);
  vec3 p = mix(aA, aB, k);
  p.z += arc * (aSeed.z - 0.5) * 1.2;
  // Reading: a soft band of light runs down the page and loops.
  float band = 1.05 - fract(uTime * 0.16 + 0.3) * 2.4;
  float read = aKind > 0.5 ? exp(-pow((aB.y - band) * 5.5, 2.0)) : 0.0;
  // Agreeing: the seal's points leave their line on an arc, staggered, and land in the seal.
  float s = aKind > 1.5 ? smoothstep(aSeed.y * 0.45, aSeed.y * 0.45 + 0.55, uAccept) : 0.0;
  float sa = sin(s * 3.14159);
  p = mix(p, aC, s);
  p.z += sa * 0.5;
  p.y += sa * 0.18;
  float pulse = s * exp(-max(uSince, 0.0) * 2.2) * step(0.0, uSince);
  p.xy += (aC.xy - vec2(0.52, -0.78)) * pulse * 0.25;
  p.xy += vec2(sin(uTime * 1.2 + aSeed.w * 19.0), cos(uTime * 1.05 + aSeed.y * 13.0)) * 0.006 * (1.0 + aKind);
  float base = aKind < 0.5 ? 0.55 : 0.32 + 0.4 * aSeed.z;
  vAlpha = k * mix(base * (1.0 + read * 1.3), 0.95, s) * (1.0 + arc * 0.3);
  vTint = max(read * 0.75, s);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (0.7 + 0.6 * aSeed.w) * (1.0 + s * 0.45 + pulse * 0.8 + read * 0.25) * (6.0 / -mv.z);
}`;
const HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

type Fade = { mat: Material & { opacity: number }; base: number } | { uni: { value: number }; base: number };

/**
 * @param opts.providers The Settings presets offered here (src/ui/settings.ts); the tiles name
 *   only those: ChatGPT, or OpenAI's key when sign-in is gone, then Anthropic, Kimi, any API.
 */
// Step 6's app window: each point gathers from somewhere in the box (aA) into its place, then
// breathes a little.
const INVITE_VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform float uForm;
attribute vec3 aA;
attribute vec4 aSeed;
attribute float aAlpha;
varying float vTint;
varying float vAlpha;
void main() {
  float k = clamp(uForm * 0.9 - aSeed.x * 0.5, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 p = mix(aA, position, k);
  p.x += sin(uTime * 0.7 + aSeed.y * 6.2832) * 0.01;
  p.y += cos(uTime * 0.6 + aSeed.z * 6.2832) * 0.01;
  vTint = 0.0;
  vAlpha = aAlpha * (0.25 + 0.75 * k) * (0.72 + 0.28 * sin(uTime * 1.4 + aSeed.w * 6.2832));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uDpr * (6.0 / -mv.z);
}`;

// Step 6's people: a head and a fading tail (positions set on the CPU each frame), shown by uOn.
const COMET_VERT = /* glsl */ `
uniform float uDpr;
uniform float uSize;
uniform float uOn;
attribute float aAlpha;
attribute float aSize;
varying float vTint;
varying float vAlpha;
void main() {
  vTint = 0.0;
  vAlpha = aAlpha * uOn;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * aSize * uDpr * (6.0 / -mv.z);
}`;

export function createWelcomeScene(host: HTMLElement, opts: { reduced: boolean; providers: string[]; start?: number }): WelcomeScene {
  const has = (id: string) => opts.providers.includes(id) || (id === "chatgpt" && opts.providers.includes("oauth-openai"));
  const PROVIDERS = TILES.filter((t) => (t.id === "openai" ? !has("chatgpt") && has("openai") : has(t.id))).slice(0, 4);
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1.6, 0.1, 50);
  camera.position.set(0, 0, 7);

  const root = new Group();
  scene.add(root);

  const fg = new Color(0x222222), accent = new Color(0x3b6ff5);
  const dpr = { value: 1 };
  const shaders: ShaderMaterial[] = [];
  const lineMats: LineBasicMaterial[] = [];
  const soft = <U extends Record<string, { value: unknown }>>(vert: string, size: number, uniforms?: U) => {
    const base = { uTime: { value: 0 }, uDpr: dpr, uSize: { value: size }, uColor: { value: fg }, uAccent: { value: accent }, uOpacity: { value: 1 } };
    const m = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: SOFT_FRAG,
      uniforms: { ...base, ...uniforms },
      transparent: true,
      depthWrite: false,
    });
    shaders.push(m);
    // Typed with the uniforms it was made with, so the frame reads them by name.
    return m as ShaderMaterial & { uniforms: typeof base & U };
  };
  const lineMat = (accentLine = false, opacity = 1) => {
    const m = new LineBasicMaterial({ color: accentLine ? accent : fg, transparent: true, opacity, depthWrite: false });
    (m.userData as { accent?: boolean }).accent = accentLine;
    lineMats.push(m);
    return m;
  };

  // --- Step 1: prompt → app ------------------------------------------------------------
  const s1 = new Group();
  const N1 = 2600;
  const WIN_X = -1.05;
  const PILL_W = 2.9, PILL_H = 0.62;
  const pill = roundRect(0, 0, PILL_W, PILL_H, PILL_H / 2);
  // With reduced motion the still frame shows the prompt above the app it built.
  const promptY = opts.reduced ? 1.42 : 0;
  const win = [
    roundRect(1.05, 0, 2.9, 2.0, 0.14),
    poly([[-0.4, 0.74], [2.5, 0.74]]),
    rect(-0.2, 0.25, 1.05, 0.48),
    rect(-0.2, -0.62, 1.0, 0.02),
    rect(1.15, -0.62, 2.3, 0.02),
  ] as const;
  const A = new Float32Array(N1 * 3), B = new Float32Array(N1 * 3), seed1 = new Float32Array(N1 * 4), tint1 = new Float32Array(N1), text1 = new Float32Array(N1 * 2);
  for (let i = 0; i < N1; i++) {
    // The prompt: its bubble, and the typed text (placed along it in the shader).
    let a: [number, number];
    if (rand() < 0.36) a = at(pill);
    else {
      text1.set([1, rand()], i * 2); // placed on its word in the shader
      a = [0, 0];
    }
    A.set([a[0], a[1], (rand() - 0.5) * 0.05], i * 3); // both shapes centred in the frame
    // The app window: frame, header, a heading block, two cards, a button.
    let b: [number, number];
    const q = rand();
    let t = 0;
    if (q < 0.26) b = at(win[0]);
    else if (q < 0.3) b = at(win[1]);
    else if (q < 0.33) b = [-0.2 + Math.floor(rand() * 3) * 0.12 + (rand() - 0.5) * 0.03, 0.87 + (rand() - 0.5) * 0.03];
    else if (q < 0.43) b = [-0.2 + rand() * 1.25, 0.25 + rand() * 0.23];
    else if (q < 0.48) b = [-0.2 + rand() * 1.9, 0.08 + (rand() - 0.5) * 0.02];
    else if (q < 0.66) b = at(rand() < 0.5 ? win[3] : win[4]);
    else if (q < 0.78) b = rand() < 0.5 ? [-0.2 + rand() * 1.2, -0.62 + rand() * 0.64] : [1.15 + rand() * 1.15, -0.62 + rand() * 0.64];
    else { b = [1.66 + rand() * 0.78, -0.95 + rand() * 0.18]; t = 1; } // the button, filled
    B.set([b[0] + WIN_X, b[1], (rand() - 0.5) * 0.04], i * 3);
    seed1.set([rand(), rand(), rand(), rand()], i * 4);
    tint1[i] = t;
  }
  const flowGeo = new BufferGeometry();
  flowGeo.setAttribute("position", new BufferAttribute(new Float32Array(N1 * 3), 3));
  flowGeo.setAttribute("aA", new BufferAttribute(A, 3));
  flowGeo.setAttribute("aB", new BufferAttribute(B, 3));
  flowGeo.setAttribute("aSeed", new BufferAttribute(seed1, 4));
  flowGeo.setAttribute("aTint", new BufferAttribute(tint1, 1));
  flowGeo.setAttribute("aText", new BufferAttribute(text1, 2));
  const flowWords = Array.from({ length: 14 }, () => new Vector4()), flowCum = new Array<number>(14).fill(1);
  const flowMat = soft(FLOW_VERT, 2.2, {
    uPhase: { value: 0 }, uLaunch: { value: 2 }, uLift: { value: promptY }, uStill: { value: opts.reduced ? 1 : 0 },
    uWords: { value: flowWords }, uCum: { value: flowCum }, uN: { value: 1 },
  });
  const flow = new Points(flowGeo, flowMat);
  flow.frustumCulled = false;
  const pillMat = lineMat(false, 0.5), winMat = lineMat(false, 0.28);
  const pillLine = lines([pill], pillMat);
  const winLines = lines([...win, roundRect(2.05, -0.86, 0.9, 0.22, 0.11)], winMat);
  winLines.position.x = WIN_X;
  s1.add(winLines, pillLine, flow);
  root.add(s1);

  // The prompt, typed as words of light: a caret runs ahead, each word shimmers as it lands,
  // the lines wrap, then a send pulse. Every loop lays out different words.
  const one = (size: number) => {
    const g = new BufferGeometry();
    const pos = new BufferAttribute(new Float32Array(3), 3), alpha = new BufferAttribute(new Float32Array([1]), 1);
    g.setAttribute("position", pos);
    g.setAttribute("aAlpha", alpha);
    g.setAttribute("aTint", new BufferAttribute(new Float32Array([1]), 1));
    const m = soft(DOT_VERT, size);
    const pt = new Points(g, m);
    pt.frustumCulled = false;
    s1.add(pt);
    return { g, m, pt, pos, alpha };
  };
  const caret = one(7);
  const send = one(11);
  const SEND_X = PILL_W / 2 - 0.24;
  const cycle = { start: 0, launch: 2, len: 7, end: 1.5, words: [] as Array<[number, number, number, number]> };
  const newCycle = (at: number) => {
    cycle.start = at;
    const left = -PILL_W / 2 + 0.22, right = SEND_X - 0.2;
    const lines = [0.1, -0.1];
    const words: Array<[number, number, number, number]> = [];
    let x = left, line = 0, c = 0.45;
    const stop = left + (right - left) * (0.35 + rand() * 0.45); // how far the second line runs
    while (words.length < 14) {
      const wdt = 0.12 + Math.pow(rand(), 1.4) * 0.38;
      if (x + wdt > right) { if (line === 1) break; line = 1; x = left; }
      if (line === 1 && x + wdt > stop) break;
      words.push([x, lines[line]!, wdt, c]);
      c += wdt * TYPE_PER_W + 0.045 + rand() * 0.065; // its typing time, then a short gap
      x += wdt + 0.075;
    }
    cycle.words = words;
    cycle.end = c;
    cycle.launch = c + 0.55;
    cycle.len = cycle.launch + 5;
    const total = words.reduce((n, w) => n + w[2], 0);
    let cum = 0;
    words.forEach((w, i) => {
      cum += w[2] / total;
      flowWords[i]!.set(w[0], w[1], w[2], w[3]); // at most 14 words, one Vector4 each
      flowCum[i] = i === words.length - 1 ? 1.0001 : cum;
    });
    flowMat.uniforms.uN.value = words.length;
  };
  newCycle(0);

  // --- Step 2: the tab, sealed -----------------------------------------------------------
  const s2 = new Group();
  const tabFrame = roundRect(0, 0, 3.3, 2.15, 0.16);
  const tabShape = poly([[-1.35, 0.78], [-1.3, 0.97], [-0.42, 0.97], [-0.36, 0.78]]);
  const bar = poly([[-1.65, 0.78], [1.65, 0.78]]);
  const frameLines = lines([tabFrame, tabShape, bar], lineMat(false, 0.55));
  const EN = 1400;
  const edgePos = new Float32Array(EN * 3), edgeS = new Float32Array(EN), edgeJ = new Float32Array(EN);
  const perim = [tabFrame, tabShape, bar] as const;
  for (let i = 0; i < EN; i++) {
    const path = i < EN * 0.82 ? perim[0] : i < EN * 0.92 ? perim[1] : perim[2];
    const u = rand();
    edgePos.set([...at(path, u), 0], i * 3);
    edgeS[i] = u;
    edgeJ[i] = rand();
  }
  const edgeGeo = new BufferGeometry();
  edgeGeo.setAttribute("position", new BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute("aS", new BufferAttribute(edgeS, 1));
  edgeGeo.setAttribute("aJit", new BufferAttribute(edgeJ, 1));
  const edgeMat = soft(EDGE_VERT, 1.6);
  const edges = new Points(edgeGeo, edgeMat);
  const dotsGeo = new BufferGeometry();
  const dots = new Float32Array(9);
  for (let i = 0; i < 3; i++) dots.set([1.2 + i * 0.13, 0.88, 0], i * 3);
  dotsGeo.setAttribute("position", new BufferAttribute(dots, 3));
  dotsGeo.setAttribute("aAlpha", new BufferAttribute(new Float32Array([0.5, 0.5, 0.5]), 1));
  dotsGeo.setAttribute("aTint", new BufferAttribute(new Float32Array(3), 1));
  const tabDots = new Points(dotsGeo, soft(DOT_VERT, 3.2));
  // Inside the tab, a Linux machine: a screen on a stand, its frame lit like the tab's, a
  // terminal on it with its title bar, and the session typing out line by line (the dev server
  // starting, the AI writing a file, the page compiling), a caret where the typing is.
  const SCR = { w: 2.3, h: 1.36, y: 0.0 };
  const screenFrame = roundRect(0, SCR.y, SCR.w, SCR.h, 0.09);
  const titleBar = poly([[-SCR.w / 2, SCR.y + SCR.h / 2 - 0.2], [SCR.w / 2, SCR.y + SCR.h / 2 - 0.2]]);
  const neck = poly([[-0.07, SCR.y - SCR.h / 2], [-0.1, -0.86], [0.1, -0.86], [0.07, SCR.y - SCR.h / 2]]);
  const base = roundRect(0, -0.88, 0.62, 0.05, 0.025);
  const computerLines = lines([screenFrame, titleBar, neck, base], lineMat(false, 0.5));
  const PCN = 820;
  const scrPos = new Float32Array(PCN * 3), scrS = new Float32Array(PCN), scrJ = new Float32Array(PCN);
  for (let k = 0; k < PCN; k++) {
    const q = k / PCN, path = q < 0.8 ? screenFrame : q < 0.88 ? titleBar : q < 0.95 ? base : neck, u = rand();
    scrPos.set([...at(path, u), 0.001], k * 3);
    scrS[k] = u; scrJ[k] = rand();
  }
  const scrGeo = new BufferGeometry();
  scrGeo.setAttribute("position", new BufferAttribute(scrPos, 3));
  scrGeo.setAttribute("aS", new BufferAttribute(scrS, 1));
  scrGeo.setAttribute("aJit", new BufferAttribute(scrJ, 1));
  const screenEdges = new Points(scrGeo, soft(EDGE_VERT, 1.3));
  // The title bar: three dots and where the shell is.
  const left = -SCR.w / 2 + 0.16, titleY = SCR.y + SCR.h / 2 - 0.1;
  const title: Array<[number, number, number, number]> = [];
  for (let d = 0; d < 3; d++) for (let k = 0; k < 14; k++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.022; title.push([left + d * 0.075 + Math.cos(a) * r, titleY + Math.sin(a) * r, 0.35, 0]); }
  for (const [x, y] of textDots("linux  ~/app", left + 0.36, titleY, 0.075, 0.5, rand)) title.push([x, y, 0.45, 0]);
  // The session, a line at a time: [text, accent], typed in order.
  const SESSION: Array<[string, boolean]> = [
    ["$ npm run dev", false],
    ["  ready on localhost:3000", false],
    ["agent: writing app/page.jsx", true],
    ["  compiled / in 412ms", false],
    ["$ ", false],
  ];
  const lineH = 0.19, top = titleY - 0.26;
  const codeXY: number[] = [], codeOrder: number[] = [], codeTint: number[] = [], codeAlpha: number[] = [];
  const lineEnds: Array<[number, number]> = [];
  const totalChars = SESSION.reduce((a, [t]) => a + t.length, 0);
  let before = 0;
  SESSION.forEach(([text, accent], row) => {
    const y = top - row * lineH;
    const dots = textDots(text, left, y, 0.088, 0.62, rand);
    let end = left;
    for (const [x, py, f] of dots) {
      codeXY.push(x, py);
      codeOrder.push((before + f * text.length) / totalChars);
      // The prompt's $ in the accent; the AI's line all accent; output a little quieter.
      const dollar = text.startsWith("$") && f * text.length < 1.2;
      codeTint.push(accent || dollar ? 1 : 0);
      codeAlpha.push(accent || dollar ? 0.95 : text.startsWith(" ") ? 0.5 : 0.8);
      end = Math.max(end, x);
    }
    lineEnds.push([text.trim() ? end + 0.03 : left + 0.13, y]);
    before += text.length;
  });
  const CN = codeOrder.length;
  const codePos = new Float32Array(CN * 3), codeA = new Float32Array(CN), codeT = new Float32Array(codeTint);
  for (let k = 0; k < CN; k++) codePos.set([codeXY[k * 2]!, codeXY[k * 2 + 1]!, 0.002], k * 3);
  const codeGeo = new BufferGeometry();
  codeGeo.setAttribute("position", new BufferAttribute(codePos, 3));
  const codeAAttr = new BufferAttribute(codeA, 1);
  codeGeo.setAttribute("aAlpha", codeAAttr);
  codeGeo.setAttribute("aTint", new BufferAttribute(codeT, 1));
  const code = new Points(codeGeo, soft(DOT_VERT, 1.35));
  const titleGeo = new BufferGeometry();
  titleGeo.setAttribute("position", new BufferAttribute(new Float32Array(title.flatMap(([x, y]) => [x, y, 0.002])), 3));
  titleGeo.setAttribute("aAlpha", new BufferAttribute(new Float32Array(title.map((p) => p[2])), 1));
  titleGeo.setAttribute("aTint", new BufferAttribute(new Float32Array(title.map((p) => p[3])), 1));
  const titleDots = new Points(titleGeo, soft(DOT_VERT, 1.3));
  // The caret: a short upright of accent points at the end of what is typed; it blinks while it waits.
  const KN = 26;
  const caretPos = new Float32Array(KN * 3), caretBase = new Float32Array(KN * 2);
  for (let k = 0; k < KN; k++) caretBase.set([(rand() - 0.5) * 0.02, (rand() - 0.5) * 0.1], k * 2);
  const caretGeo = new BufferGeometry();
  const caretPosAttr = new BufferAttribute(caretPos, 3);
  caretGeo.setAttribute("position", caretPosAttr);
  caretGeo.setAttribute("aAlpha", new BufferAttribute(new Float32Array(KN).fill(0.95), 1));
  caretGeo.setAttribute("aTint", new BufferAttribute(new Float32Array(KN).fill(1), 1));
  const caretDots = new Points(caretGeo, soft(DOT_VERT, 1.8));
  caretDots.frustumCulled = false;
  /** Where the typing is (0..1) at time t: types for 6 s, holds 2 s, clears, again. */
  const typedAt = (t: number) => (opts.reduced ? 1 : Math.min(1, (t % 8) / 6));
  let codeHead = -1;
  // Particles loose inside the tab, bouncing off its walls.
  const BN = 220;
  const bPos = new Float32Array(BN * 3), bVel = new Float32Array(BN * 3), bA = new Float32Array(BN), bT = new Float32Array(BN);
  const box = { x: 1.5, yTop: 0.66, yBot: -0.95, z: 0.35 };
  for (let i = 0; i < BN; i++) {
    bPos.set([(rand() - 0.5) * 2 * box.x, box.yBot + rand() * (box.yTop - box.yBot), (rand() - 0.5) * 2 * box.z], i * 3);
    const a = rand() * Math.PI * 2, sp = 0.15 + rand() * 0.35;
    bVel.set([Math.cos(a) * sp, Math.sin(a) * sp, (rand() - 0.5) * 0.1], i * 3);
    bA[i] = 0.25 + rand() * 0.55;
    bT[i] = rand() < 0.25 ? 1 : 0;
  }
  const bGeo = new BufferGeometry();
  const bPosAttr = new BufferAttribute(bPos, 3);
  bGeo.setAttribute("position", bPosAttr);
  bGeo.setAttribute("aAlpha", new BufferAttribute(bA, 1));
  bGeo.setAttribute("aTint", new BufferAttribute(bT, 1));
  const bouncers = new Points(bGeo, soft(DOT_VERT, 1.8));
  bouncers.frustumCulled = false;
  s2.add(frameLines, edges, tabDots, computerLines, screenEdges, titleDots, code, caretDots, bouncers);
  s2.rotation.x = -0.16;
  root.add(s2);

  // --- Step 3: providers plug into the mark ---------------------------------------------
  // The mark in points, like step 1 and the boot screen. A provider's tile lights up, a stream
  // of particles curves from it into the mark, and the mark ripples where it lands.
  const s3 = new Group();
  const R = 0.8;
  const tmpV = new Vector3();
  const MN = 2600;
  const mPos = new Float32Array(MN * 3), mSeed = new Float32Array(MN * 4), mDot = new Float32Array(MN);
  const markShape = markMesh(R);
  // (setRandomGenerator is in three's sampler but not yet in @types/three.)
  const sampler = (new MeshSurfaceSampler(markShape) as MeshSurfaceSampler & { setRandomGenerator(f: () => number): MeshSurfaceSampler }).setRandomGenerator(rand).build();
  for (let i = 0; i < MN; i++) {
    sampler.sample(tmpV);
    mPos.set([tmpV.x, tmpV.y, (rand() - 0.5) * 0.12], i * 3);
    mSeed.set([rand(), rand(), rand(), rand()], i * 4);
    // The dot is the only part right of the n's right leg (x 44.5 of 64).
    mDot[i] = tmpV.x > (46 - 32) * R / 17 ? 1 : 0;
  }
  markShape.geometry.dispose();
  const markGeo = new BufferGeometry();
  markGeo.setAttribute("position", new BufferAttribute(mPos, 3));
  markGeo.setAttribute("aSeed", new BufferAttribute(mSeed, 4));
  markGeo.setAttribute("aDot", new BufferAttribute(mDot, 1));
  const markMat = soft(MARK_VERT, 2.1, { uRip: { value: 99 }, uHit: { value: [R, 0] as [number, number] }, uConn: { value: 0 } });
  let connectAt = -99, conn = 0, connGoal = 0, tilesVis = 1;
  const below = new Vector3(0.35, -2.5, 0.5);
  const mark = new Points(markGeo, markMat);
  mark.frustumCulled = false;
  const haloOpacity = { value: 0.2 };
  const halo = new Mesh(
    new PlaneGeometry(3.6, 3.6),
    new ShaderMaterial({ vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, uniforms: { uAccent: { value: accent }, uOpacity: haloOpacity }, transparent: true, depthWrite: false }),
  );
  const haloMat = halo.material;
  let haloBase = 0.2;
  shaders.push(haloMat);
  halo.position.z = -0.4;
  const SN = 420;
  const sSeed = new Float32Array(SN * 4);
  for (let i = 0; i < SN; i++) sSeed.set([rand(), rand(), rand(), rand()], i * 4);
  const streamGeo = new BufferGeometry();
  streamGeo.setAttribute("position", new BufferAttribute(new Float32Array(SN * 3), 3));
  streamGeo.setAttribute("aSeed", new BufferAttribute(sSeed, 4));
  const streamMat = soft(STREAM_VERT, 3, {
    uSince: { value: 99 },
    uP0: { value: new Vector3() }, uP1: { value: new Vector3() }, uP2: { value: new Vector3() },
  });
  const stream = new Points(streamGeo, streamMat);
  stream.frustumCulled = false;
  s3.add(halo, mark, stream);
  root.add(s3);

  // The providers: DOM tiles (crisp marks, glass) placed at 3D anchors that drift.
  const tileLayer = document.createElement("div");
  tileLayer.className = "wl-tiles";
  host.appendChild(tileLayer);
  const tiles = PROVIDERS.map((p) => {
    const el = document.createElement("div");
    el.className = "wl-tile";
    el.innerHTML = `${p.svg}<span>${p.name}</span>`;
    tileLayer.appendChild(el);
    return el;
  });
  // Where they sit: two each side, on an arc, at different depths; three when narrow.
  // Each anchor is the tile's inner edge (the side facing the mark), so the stream leaves
  // from there and a long name grows outward.
  type Slot = [number, number, number];
  const LAYOUTS: Record<number, Slot[]> = {
    4: [[-1.3, 0.52, 0.2], [-1.22, -0.5, -0.1], [1.22, 0.5, -0.1], [1.3, -0.52, 0.2]],
    3: [[-1.2, 0.55, 0.15], [-1.2, -0.55, -0.05], [1.2, -0.1, 0.12]],
    2: [[-1.25, 0.1, 0.12], [1.25, -0.1, 0.12]],
    1: [[1.25, 0, 0.12]],
  };
  /** Positions by tile; narrow shows at most three (Kimi goes first). */
  const layout = (narrow: boolean): Array<Slot | null> => {
    const shown = PROVIDERS.flatMap((p, i) => (narrow && PROVIDERS.length > 3 && p.id === "moonshot" ? [] : [i]));
    const at = LAYOUTS[shown.length] ?? [];
    return PROVIDERS.map((_, i) => (shown.includes(i) ? at[shown.indexOf(i)] ?? null : null));
  };
  let slots: Array<Slot | null> = layout(false);
  const anchors = PROVIDERS.map(() => { const o = new Group(); s3.add(o); return o; });
  const lift = PROVIDERS.map(() => 0);
  let hovered = -1;
  const enter = tiles.map((el, i) => { const f = () => { hovered = i; if (opts.reduced) frame(0); }; el.addEventListener("pointerenter", f); return f; });
  const leave = () => { hovered = -1; };
  tiles.forEach((el) => el.addEventListener("pointerleave", leave));

  // --- Step 4: the terms --------------------------------------------------------------
  const s4 = new Group();
  const PAGE_W = 1.62, PAGE_H = 2.3;
  const page = roundRect(0, 0, PAGE_W, PAGE_H, 0.12);
  const SEAL: P2 = [0.52, -0.78], SEAL_R = 0.2;
  // The text: a heading, two paragraphs, a signature line on the left of the seal.
  const L0 = -PAGE_W / 2 + 0.2;
  const rows: Array<[number, number, number]> = [[0.86, 0.78, 1.6]]; // y, width, weight
  for (let r = 0; r < 4; r++) rows.push([0.54 - r * 0.15, r === 3 ? 0.72 : 1.08 + rand() * 0.14, 1]);
  for (let r = 0; r < 4; r++) rows.push([-0.14 - r * 0.15, r === 3 ? 0.58 : 1.02 + rand() * 0.2, 1]);
  rows.push([-0.86, 0.6, 1.1]); // the signature line
  const rowLen = rows.reduce((n, r) => n + r[1] * r[2], 0);
  const check = poly([[SEAL[0] - 0.085, SEAL[1] + 0.005], [SEAL[0] - 0.02, SEAL[1] - 0.065], [SEAL[0] + 0.1, SEAL[1] + 0.075]]);
  const ring = new Path().absarc(SEAL[0], SEAL[1], SEAL_R, 0, Math.PI * 2, false);
  const N4 = 2100;
  const tA = new Float32Array(N4 * 3), tB = new Float32Array(N4 * 3), tC = new Float32Array(N4 * 3), tSeed = new Float32Array(N4 * 4), tKind = new Float32Array(N4);
  let sealN = 0;
  for (let i = 0; i < N4; i++) {
    const a = [(rand() - 0.5) * 6, (rand() - 0.5) * 3.6, (rand() - 0.5) * 2.4];
    let b: P2, order = rand(), kind = 0;
    if (rand() < 0.27) b = at(page);
    else {
      // A point on a line, by length (the heading is bolder: more points per unit).
      let u = rand() * rowLen, r = 0;
      // r stays below rows.length.
      while (r < rows.length - 1 && u > rows[r]![1] * rows[r]![2]) { u -= rows[r]![1] * rows[r]![2]; r++; }
      const [y, wdt, wt] = rows[r]!;
      const f = u / (wdt * wt);
      b = [L0 + f * wdt, y + (rand() - 0.5) * (wt > 1.3 ? 0.05 : 0.025)];
      order = (r + f) / rows.length;
      kind = rand() < 0.2 ? 2 : 1;
    }
    // A seal point: on the ring (two in three) or the check.
    let c: P2 = b;
    if (kind === 2) { c = sealN++ % 3 === 2 ? at(check) : at(ring); c = [c[0] + (rand() - 0.5) * 0.015, c[1] + (rand() - 0.5) * 0.015]; }
    tA.set(a, i * 3);
    tB.set([b[0], b[1], (rand() - 0.5) * 0.04], i * 3);
    tC.set([c[0], c[1], 0.06], i * 3);
    tSeed.set([order, rand(), rand(), rand()], i * 4);
    tKind[i] = kind;
  }
  const termsGeo = new BufferGeometry();
  termsGeo.setAttribute("position", new BufferAttribute(new Float32Array(N4 * 3), 3));
  termsGeo.setAttribute("aA", new BufferAttribute(tA, 3));
  termsGeo.setAttribute("aB", new BufferAttribute(tB, 3));
  termsGeo.setAttribute("aC", new BufferAttribute(tC, 3));
  termsGeo.setAttribute("aSeed", new BufferAttribute(tSeed, 4));
  termsGeo.setAttribute("aKind", new BufferAttribute(tKind, 1));
  const termsMat = soft(TERMS_VERT, 2.3, { uForm: { value: 0 }, uAccept: { value: 0 }, uSince: { value: -1 }, uStill: { value: opts.reduced ? 1 : 0 } });
  const termsPts = new Points(termsGeo, termsMat);
  termsPts.frustumCulled = false;
  const pageMat = lineMat(false, 0.22);
  const sealMat = lineMat(true, 0.5);
  const sealLine = lines([ring], sealMat);
  s4.add(lines([page], pageMat), sealLine, termsPts);
  root.add(s4);
  let shownAt = 0, accept = 0, acceptGoal = 0, acceptAt = -99;

  // --- Step 6: an invite ---------------------------------------------------------------
  const s5 = new Group();
  const IW = 3.0, IH = 1.96;
  const iFrame = roundRect(0, 0, IW, IH, 0.14);
  const iHead = poly([[-IW / 2 + 0.1, IH / 2 - 0.28], [IW / 2 - 0.1, IH / 2 - 0.28]]);
  const iCards = [-1.0, 0, 1.0].map((cx) => rect(cx - 0.42, -0.78, cx + 0.42, 0.12));
  const N5 = 1500;
  const iP = new Float32Array(N5 * 3), iA = new Float32Array(N5 * 3), iSeed = new Float32Array(N5 * 4), iAlpha = new Float32Array(N5);
  for (let i = 0; i < N5; i++) {
    // The frame, its header rule, a heading and a line of text, then three cards (edge and fill).
    const q = rand();
    let p: P2, al = 1;
    if (q < 0.34) p = at(iFrame);
    else if (q < 0.4) { p = at(iHead); al = 0.7; }
    else if (q < 0.5) p = [-1.38 + rand() * 1.15, 0.5 + (rand() - 0.5) * 0.07];
    else if (q < 0.56) { p = [-1.38 + rand() * 1.9, 0.33 + (rand() - 0.5) * 0.02]; al = 0.55; }
    else {
      const k = Math.floor(rand() * 3);
      if (rand() < 0.6) { p = at(iCards[k]!); al = 0.85; }
      else { p = [(k - 1) * 1.0 - 0.38 + rand() * 0.76, -0.74 + rand() * 0.82]; al = 0.3; }
    }
    iP.set([p[0], p[1], (rand() - 0.5) * 0.04], i * 3);
    iA.set([(rand() - 0.5) * 6, (rand() - 0.5) * 3.6, (rand() - 0.5) * 2.2], i * 3);
    iSeed.set([rand(), rand(), rand(), rand()], i * 4);
    iAlpha[i] = al;
  }
  const iGeo = new BufferGeometry();
  iGeo.setAttribute("position", new BufferAttribute(iP, 3));
  iGeo.setAttribute("aA", new BufferAttribute(iA, 3));
  iGeo.setAttribute("aSeed", new BufferAttribute(iSeed, 4));
  iGeo.setAttribute("aAlpha", new BufferAttribute(iAlpha, 1));
  const inviteMat = soft(INVITE_VERT, 2.1, { uForm: { value: opts.reduced ? 2 : 0 } });
  const invitePts = new Points(iGeo, inviteMat);
  invitePts.frustumCulled = false;
  s5.add(lines([iFrame], lineMat(false, 0.14)), invitePts);
  // The people: a comet each, led by a small cursor in the same colour.
  const TRAIL = 56;
  const cursor = poly([[0, 0], [0, -0.22], [0.058, -0.168], [0.1, -0.252], [0.132, -0.236], [0.092, -0.152], [0.162, -0.152], [0, 0]]);
  const PATHS = [
    { cx: -0.35, cy: 0.05, ax: 1.05, ay: 0.52, w1: 0.37, w2: 0.53, p1: 0.0, p2: 1.1 },
    { cx: 0.4, cy: -0.1, ax: 0.95, ay: 0.6, w1: 0.29, w2: 0.47, p1: 2.1, p2: 0.3 },
    { cx: 0.0, cy: 0.0, ax: 1.15, ay: 0.45, w1: 0.43, w2: 0.31, p1: 4.0, p2: 2.6 },
    { cx: -0.1, cy: -0.2, ax: 0.8, ay: 0.55, w1: 0.33, w2: 0.59, p1: 5.2, p2: 4.4 },
  ];
  let dark = true;
  const comets = PATHS.map((path) => {
    const pos = new BufferAttribute(new Float32Array(TRAIL * 3), 3);
    const alpha = new Float32Array(TRAIL), size = new Float32Array(TRAIL);
    for (let j = 0; j < TRAIL; j++) {
      const f = j / TRAIL;
      alpha[j] = j === 0 ? 1 : Math.pow(1 - f, 1.7) * 0.85;
      size[j] = j === 0 ? 3.2 : 0.5 + (1 - f) * 1.3;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", pos);
    geo.setAttribute("aAlpha", new BufferAttribute(alpha, 1));
    geo.setAttribute("aSize", new BufferAttribute(size, 1));
    const base = new Color(0xffffff), shown = new Color(0xffffff);
    const mat = soft(COMET_VERT, 2.2, { uColor: { value: shown }, uOn: { value: 0 } });
    const pts = new Points(geo, mat);
    pts.frustumCulled = false;
    // Not in lineMats: its colour is the person's, not the theme's.
    const arrowMat = new LineBasicMaterial({ color: shown, transparent: true, opacity: 0.95, depthWrite: false });
    const arrow = lines([cursor], arrowMat);
    s5.add(pts, arrow);
    return { path, pos, mat, arrow, arrowMat, base, shown, on: 0, goal: 0 };
  });
  const shade = () => {
    // On a light page a pastel needs depth to read; on a dark one it glows as it is.
    for (const c of comets) c.shown.copy(c.base).lerp(new Color(0x000000), dark ? 0 : 0.38);
  };
  const head = (c: (typeof comets)[number], t: number): P2 => {
    const q = c.path;
    return [q.cx + q.ax * Math.sin(q.w1 * t + q.p1), q.cy + q.ay * Math.sin(q.w2 * t + q.p2)];
  };
  root.add(s5);
  let inviteAt = 0;

  // --- fades between steps -------------------------------------------------------------
  const groups = [s1, s2, s3, s4, s5];
  const fades: Fade[][] = groups.map((g) => {
    const out: Fade[] = [];
    const seen = new Set<unknown>();
    g.traverse((o: Object3D) => {
      const m = (o as Drawn).material as Material | undefined;
      if (!m || seen.has(m)) return;
      seen.add(m);
      if (m instanceof ShaderMaterial) out.push({ uni: m.uniforms.uOpacity as { value: number }, base: (m.uniforms.uOpacity as { value: number }).value });
      else out.push({ mat: m, base: (m as Material & { opacity: number }).opacity });
    });
    return out;
  });
  /** The group each step shows: the connect step (4) keeps step 3's mark; 5 is an invite; 6 (the stack) is none of them. */
  const groupOf = (i: number) => (i === 6 ? -1 : i === 5 ? 4 : i === 3 ? 3 : i === 4 ? 2 : Math.min(i, 2));
  /** Step 6's picture, made the first time a stack is shown; it fades in as the groups fade out. */
  let stack: StackLayer | null = null;
  let stackVis = 0;
  /** Where the logo sits (the dialog's device frame round it): eased toward the goal, so a switch glides. */
  const place = { scale: 1, center: 0.47 }, placeGoal = { scale: 1, center: 0.47 };
  let step = opts.start ?? 0;
  const vis: number[] = groups.map((_, i) => (i === groupOf(step) ? 1 : 0));
  const applyVis = () => {
    groups.forEach((g, i) => {
      const v = vis[i]!;
      g.visible = v > 0.003;
      const e = v * v * (3 - 2 * v);
      for (const f of fades[i]!) { if ("uni" in f) f.uni.value = f.base * e; else f.mat.opacity = f.base * e; }
      g.scale.setScalar(0.9 + 0.1 * e);
      g.position.z = (1 - e) * -0.8;
    });
    // The DOM parts follow their step's group.
    tileLayer.hidden = !s3.visible || tilesVis < 0.01;
  };

  // --- pointer -------------------------------------------------------------------------
  let px = 0, py = 0, mx: number | null = null, my: number | null = null;
  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top;
    px = (mx / r.width) * 2 - 1; py = (my / r.height) * 2 - 1;
    if (opts.reduced) frame(0);
  };
  const onLeave = () => { mx = my = null; px = py = 0; if (opts.reduced) frame(0); };
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerleave", onLeave);

  // --- size ----------------------------------------------------------------------------
  let w = 0, h = 0;
  const resize = () => {
    const nw = host.clientWidth, nh = host.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    dpr.value = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr.value);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep about 6.4 units across in view, whatever the box's shape.
    const halfW = 3.25, halfH = 1.9;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    camera.position.z = Math.max(halfH / tan, halfW / (tan * camera.aspect));
    camera.updateProjectionMatrix();
    stack?.setSize(w, h, dpr.value);
    slots = layout(w < 370);
    tileLayer.dataset.narrow = w < 370 ? "1" : "";
    if (opts.reduced) frame(0);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  // --- frame ---------------------------------------------------------------------------
  let time = 0;
  let active = 0, activeSince = 0;
  const tmp = new Vector3(), to3 = new Vector3();
  const frame = (dt: number) => {
    time += dt;
    // Reduced motion: each step's still frame is a moment that shows what it means.
    const t = opts.reduced ? [3.9, 2.2, 0, 1.6, 0, 4.2, 0][step]! : time; // step is 0..6
    const gi = groupOf(step);
    if (!opts.reduced) for (let i = 0; i < groups.length; i++) vis[i] = MathUtils.damp(vis[i]!, i === gi ? 1 : 0, 6, dt);
    const connectMode = step === 4;
    tilesVis = opts.reduced ? (connectMode ? 0 : 1) : MathUtils.damp(tilesVis, connectMode ? 0 : 1, 7, dt);
    conn = opts.reduced ? connGoal : MathUtils.damp(conn, connGoal, 3, dt);
    applyVis();
    for (const m of shaders) if (m.uniforms.uTime) m.uniforms.uTime.value = t;

    root.rotation.y = opts.reduced ? px * 0.16 : MathUtils.damp(root.rotation.y, px * 0.16, 3, dt);
    root.rotation.x = opts.reduced ? py * 0.08 : MathUtils.damp(root.rotation.x, py * 0.08, 3, dt);

    if (s1.visible) {
      if (!opts.reduced && time - cycle.start > cycle.len) newCycle(time);
      const L = cycle.launch;
      const ph = opts.reduced ? L + 2.5 : time - cycle.start;
      const lift = promptY + smooth(L - 0.34, L - 0.1, ph) * 0.07;
      flowMat.uniforms.uPhase.value = ph;
      flowMat.uniforms.uLaunch.value = L;
      flowMat.uniforms.uLift.value = lift;
      pillLine.position.y = lift;
      pillMat.opacity *= opts.reduced ? 1 : smooth(0, 0.3, ph) * (1 - smooth(L, L + 0.6, ph));
      winMat.opacity *= opts.reduced ? 1 : smooth(L + 1.4, L + 2.4, ph) * (1 - smooth(L + 4.0, L + 4.7, ph));
      // The caret: ahead of the word being typed, blinking once the words are done.
      const ws = cycle.words, w0 = ws[0]!; // a cycle always has a word
      let cx = w0[0], cy = w0[1];
      for (const [x, y, wdt, t0] of ws) {
        if (ph < t0) break;
        cx = x + wdt * Math.min(1, (ph - t0) / (wdt * TYPE_PER_W)) + 0.04;
        cy = y;
      }
      const blink = ph > cycle.end ? (Math.floor(ph * 2.4) % 2 ? 0.25 : 1) : 1;
      const caretOn = opts.reduced ? 0 : smooth(0.15, 0.4, ph) * (1 - smooth(L - 0.35, L - 0.2, ph));
      (caret.pos.array as Float32Array).set([cx, cy + lift, 0.02]);
      caret.pos.needsUpdate = true;
      caret.m.uniforms.uOpacity.value *= caretOn * blink;
      // Send: a soft dot at the bubble's end that flares as the prompt goes.
      const flare = opts.reduced ? 0 : Math.exp(-Math.pow((ph - (L - 0.25)) * 6, 2));
      (send.pos.array as Float32Array).set([SEND_X, lift, 0.02]);
      send.pos.needsUpdate = true;
      (send.alpha.array as Float32Array)[0] = 0.28 + 0.72 * flare;
      send.alpha.needsUpdate = true;
      send.m.uniforms.uSize.value = 11 * (1 + flare * 0.8);
      send.m.uniforms.uOpacity.value *= opts.reduced ? 1 : 1 - smooth(L, L + 0.4, ph);
    }
    if (s2.visible) {
      s2.rotation.y = Math.sin(t * 0.35) * 0.22;
      // The session types in, in order; what is typed shows, the rest waits.
      const head = typedAt(t);
      // Uploaded only when the typing moved: it holds for 2 s of every 8, and for good with reduced motion.
      if (head !== codeHead) {
        codeHead = head;
        for (let k = 0; k < CN; k++) codeA[k] = codeOrder[k]! <= head ? codeAlpha[k]! : 0;
        codeAAttr.needsUpdate = true;
      }
      // The caret: after the newest typed point on its line, or at the start of the next line.
      // lineEnds has one entry per line of SESSION.
      let cx = lineEnds[0]![0], cy = lineEnds[0]![1], best = -1;
      for (let k = 0; k < CN; k++) { const o = codeOrder[k]!; if (o <= head && o > best) { best = o; cx = codePos[k * 3]! + 0.035; cy = lineEnds[Math.round((top - codePos[k * 3 + 1]!) / lineH)]?.[1] ?? cy; } }
      if (head >= 1) [cx, cy] = lineEnds[lineEnds.length - 1]!;
      const blink = head < 1 || Math.sin(t * 6) > -0.2 ? 1 : 0.15;
      for (let k = 0; k < KN; k++) caretPos.set([cx + caretBase[k * 2]!, cy + caretBase[k * 2 + 1]!, 0.003], k * 3);
      caretPosAttr.needsUpdate = true;
      (caretDots.material).uniforms.uOpacity.value *= blink;
      if (!opts.reduced) {
        for (let i = 0; i < BN; i++) {
          for (let a = 0; a < 3; a++) {
            const k = i * 3 + a;
            bPos[k]! += bVel[k]! * dt;
            const lo = a === 0 ? -box.x : a === 1 ? box.yBot : -box.z;
            const hi = a === 0 ? box.x : a === 1 ? box.yTop : box.z;
            if (bPos[k]! < lo) { bPos[k] = lo; bVel[k] = Math.abs(bVel[k]!); }
            else if (bPos[k]! > hi) { bPos[k] = hi; bVel[k] = -Math.abs(bVel[k]!); }
          }
        }
        bPosAttr.needsUpdate = true;
      }
    }
    if (s3.visible) {
      const live = slots.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      const CYCLE = 2.8;
      const auto = live[Math.floor(t / CYCLE) % live.length] ?? -1; // -1: no tile shown
      const want = hovered >= 0 && slots[hovered] ? hovered : auto;
      if (!connectMode && want !== active) { active = want; activeSince = t; }
      let since = opts.reduced ? 1.5 : t - activeSince;
      if (!opts.reduced && !connectMode && since > CYCLE) { activeSince = t; since = 0; } // a held hover fires again
      // Step 4: no tiles; the stream comes up from the sign-in buttons below once one connects.
      if (connectMode) since = opts.reduced ? (connGoal ? 1.5 : 99) : time - connectAt;
      const projected = camera.position.z;
      anchors.forEach((a, i) => {
        const slot = slots[i];
        tiles[i]!.hidden = !slot;
        if (!slot) return;
        const on = i === active && !connectMode;
        const up = lift[i] = opts.reduced ? (on ? 1 : 0) : MathUtils.damp(lift[i]!, on ? 1 : 0, 7, dt);
        a.position.set(
          slot[0] + Math.sin(t * 0.4 + i * 1.7) * 0.04 + Math.sign(slot[0]) * up * 0.05,
          slot[1] + Math.sin(t * 0.55 + i * 2.3) * 0.05 + up * 0.06,
          slot[2] + up * 0.45,
        );
      });
      s3.updateMatrixWorld(true);
      anchors.forEach((a, i) => {
        const slot = slots[i];
        if (!slot) return;
        a.getWorldPosition(tmp);
        const depth = tmp.z;
        tmp.project(camera);
        const x = (tmp.x * 0.5 + 0.5) * w, y = (-tmp.y * 0.5 + 0.5) * h;
        const up = lift[i]!, v2 = vis[2]!;
        const scale = (projected / (projected - depth)) * (1 + up * 0.06);
        const el = tiles[i]!;
        const left = slot[0] < 0;
        el.style.transformOrigin = left ? "100% 50%" : "0 50%";
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${left ? "-100%" : "0"}, -50%) scale(${scale.toFixed(3)})`;
        el.style.zIndex = String(Math.round(depth * 100) + 100);
        el.dataset.on = i === active ? "1" : "";
        el.style.opacity = String(tilesVis * v2 * v2 * (0.72 + 0.28 * up + (depth > 0 ? 0.1 : 0)));
      });
      // The stream: from the tile, over a curve, into the nearest point of the ring.
      const from = connectMode ? below : (anchors[active]?.position ?? below);
      const dir = tmp.set(from.x, from.y, 0).normalize();
      const to = to3.set(dir.x * R, dir.y * R, 0);
      streamMat.uniforms.uP0.value.copy(from);
      streamMat.uniforms.uP2.value.copy(to);
      streamMat.uniforms.uP1.value.set((from.x + to.x) / 2, (from.y + to.y) / 2 + (from.y >= 0 ? 0.55 : -0.55), 0.5 + (from.z + to.z) / 2);
      streamMat.uniforms.uSince.value = since;
      // It lands about 1.1 s in: the ripple starts where it hits and the mark takes the tint.
      const rip = since - 1.05;
      markMat.uniforms.uRip.value = rip;
      markMat.uniforms.uHit.value[0] = to.x; markMat.uniforms.uHit.value[1] = to.y;
      markMat.uniforms.uConn.value = conn;
      const glow = rip > 0 ? Math.exp(-rip * 1.3) * Math.min(1, rip * 6) : 0;
      haloOpacity.value = (haloBase + glow * haloBase * 1.4) * vis[2]! * vis[2]!;
      mark.scale.setScalar(1 + Math.sin(t * 1.4) * 0.008 + glow * 0.025);
    }
    if (s4.visible) {
      accept = opts.reduced ? acceptGoal : MathUtils.damp(accept, acceptGoal, 2.6, dt);
      termsMat.uniforms.uForm.value = time - shownAt;
      termsMat.uniforms.uAccept.value = accept;
      // The pulse starts as the seal's points land.
      termsMat.uniforms.uSince.value = opts.reduced || !acceptGoal ? -1 : time - acceptAt - 0.75;
      sealMat.opacity *= smooth(0.55, 1, accept);
      s4.rotation.y = opts.reduced ? 0 : Math.sin(t * 0.3) * 0.12;
      s4.position.y = opts.reduced ? 0 : Math.sin(t * 0.7) * 0.025;
    }
    if (s5.visible) {
      inviteMat.uniforms.uForm.value = opts.reduced ? 2 : time - inviteAt;
      for (const c of comets) {
        c.on = opts.reduced ? c.goal : MathUtils.damp(c.on, c.goal, 3, dt);
        c.mat.uniforms.uOn.value = c.on;
        c.arrowMat.opacity *= c.on;
        c.arrow.visible = c.on > 0.01;
        if (c.on < 0.003) continue;
        const arr = c.pos.array as Float32Array;
        const q = c.path;
        for (let j = 0; j < TRAIL; j++) {
          // head() inlined: no array per trail point per frame.
          const tj = t - j * 0.028;
          arr[j * 3] = q.cx + q.ax * Math.sin(q.w1 * tj + q.p1); arr[j * 3 + 1] = q.cy + q.ay * Math.sin(q.w2 * tj + q.p2); arr[j * 3 + 2] = 0.08;
        }
        c.pos.needsUpdate = true;
        const [hx, hy] = head(c, t);
        c.arrow.position.set(hx, hy, 0.1);
      }
      s5.position.y = opts.reduced ? 0 : Math.sin(t * 0.6) * 0.02;
    }
    renderer.render(scene, camera);
    if (stack) {
      stackVis = opts.reduced ? (step === 6 ? 1 : 0) : MathUtils.damp(stackVis, step === 6 ? 1 : 0, 6, dt);
      if (stackVis > 0.003) {
        stack.tick(opts.reduced ? 0 : dt);
        stack.setOpacity(stackVis * stackVis * (3 - 2 * stackVis));
        place.scale = opts.reduced ? placeGoal.scale : MathUtils.damp(place.scale, placeGoal.scale, 8, dt);
        place.center = opts.reduced ? placeGoal.center : MathUtils.damp(place.center, placeGoal.center, 8, dt);
        stack.setPlace(place.scale, place.center);
        renderer.autoClear = false;
        renderer.render(stack.scene, stack.camera);
        renderer.autoClear = true;
      }
    }
  };

  // --- loop: only while visible --------------------------------------------------------
  let raf = 0, last = 0, acc = 0, onScreen = true;
  const loop = (now: number) => {
    const first = !last;
    acc += first ? 0.016 : Math.min(0.05, (now - last) / 1000);
    last = now;
    raf = requestAnimationFrame(loop);
    // At most ~60 fps: a 120 Hz screen would otherwise draw twice as often for nothing.
    if (!first && acc < 1 / 62) return;
    const dt = Math.min(0.05, acc);
    acc = 0;
    frame(dt);
  };
  const run = () => {
    const want = !opts.reduced && onScreen && !document.hidden;
    if (want && !raf) { last = 0; acc = 0; raf = requestAnimationFrame(loop); }
    else if (!want && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  const io = new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); run(); });
  io.observe(host);
  document.addEventListener("visibilitychange", run);
  resize();
  if (opts.reduced) frame(0);
  run();

  return {
    setStep(i) {
      if (i === 0 && step !== 0 && !opts.reduced) newCycle(time); // back on step 1: type afresh
      if (i === 3 && step !== 3) shownAt = time; // the page gathers afresh each time it shows
      if (i === 5 && step !== 5) inviteAt = time;
      step = i;
      if (opts.reduced) { vis.fill(0); if (groupOf(i) >= 0) vis[groupOf(i)] = 1; frame(0); }
    },
    setAccepted(on) {
      if (on && !acceptGoal) acceptAt = time;
      acceptGoal = on ? 1 : 0;
      if (opts.reduced) frame(0);
    },
    connect() {
      connectAt = time;
      connGoal = 1;
      if (opts.reduced) frame(0);
    },
    setConnected(on) {
      connGoal = on ? 1 : 0;
      if (opts.reduced) frame(0);
    },
    setStack(mark, at) {
      if (at) {
        placeGoal.scale = at.scale; placeGoal.center = at.center;
        // The first time, it starts where it goes.
        if (!stack) { place.scale = at.scale; place.center = at.center; }
      }
      if (!stack) {
        stack = createStackLayer({ still: opts.reduced, dark, fg: `#${fg.getHexString()}`, mark });
        if (w && h) stack.setSize(w, h, dpr.value);
      } else stack.show(mark);
      if (opts.reduced) frame(0);
    },
    setPeople(colors) {
      comets.forEach((c, k) => {
        const css = colors[k];
        if (css) toColor(css, c.base);
        c.goal = css ? 1 : 0;
      });
      shade();
      if (opts.reduced) frame(0);
    },
    setColors(fgCss, accentCss, isDark) {
      dark = isDark;
      shade();
      toColor(fgCss, fg);
      toColor(accentCss, accent);
      for (const m of shaders) m.blending = dark ? AdditiveBlending : NormalBlending;
      for (const m of lineMats) m.color.copy((m.userData as { accent?: boolean }).accent ? accent : fg);
      haloBase = dark ? 0.24 : 0.12;
      stack?.setColors(fgCss, dark);
      for (const m of shaders) m.needsUpdate = true;
      frame(0);
    },
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", run);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      scene.traverse((o) => {
        const m = o as Drawn;
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
      tiles.forEach((el, i) => { el.removeEventListener("pointerenter", enter[i]!); el.removeEventListener("pointerleave", leave); });
      tileLayer.remove();
      stack?.dispose();

      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
