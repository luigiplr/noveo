// The CLI pane's waiting picture, in the factory's points: a terminal window. While Linux starts,
// a light runs round its frame; once Linux is up the window settles and its cursor blinks; while
// the CLI downloads, points stream into a bar that fills with the download (sweeping while there
// is no number yet); while the CLI starts, the window types its prompt and output over and over,
// the cursor riding the line. The phases blend into each other on one canvas, so a change of state never
// flashes. One THREE.Points draw call, everything in the shader; a renderer of its own, made when
// the picture shows and let go when it goes (while the CLI starts it lies over the pane's
// terminal for a few seconds, then goes with the first thing the CLI prints).
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

export type WaitPhase = "boot" | "idle" | "load" | "start";

const FRAME = 0, TEXT = 1, CURSOR = 2, BAR = 3, STREAM = 4, FIELD = 5;
// The picture is twice as wide as it is tall (HarnessPicture's box): steps are in its height.
const ASPECT = 2;
type Rect = readonly [x: number, y: number, w: number, h: number];
const WIN: Rect = [0.2, 0.08, 0.6, 0.84];
const BAR_X = 0.28, BAR_W = 0.44, BAR_Y = 0.75;
const g = (n: number) => n.toFixed(4);
// The prompt line and the output line under it; typing runs PX..PX+TYPE_W on each.
const PX = 0.27, PY = 0.42, OUT_DY = 0.13, TYPE_W = 0.3, CUR_X = PX + 0.235;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
uniform float uBoot;      // 0..1, how much each phase shows (eased on the CPU)
uniform float uLoad;
uniform float uStart;
uniform float uProgress;  // the download, 0..1 (0: no number yet)
attribute vec4 aData;     // x, y (fractions of the picture), z: kind, w: seed (frame: where on it; bar: how far along)
varying float vAlpha;
varying float vTint;
void main() {
  float kind = aData.z, seed = aData.w;
  vec2 p = aData.xy * uSize; float a = 0.6; float s = 1.5; vTint = 0.0;
  float unknown = 1.0 - step(0.004, uProgress);
  float sweep = fract(uTime * 0.45);
  float head = mix(uProgress, sweep, unknown);
  // Starting: one pass types the prompt line (0..1), then the output (1..2), then holds a moment.
  float cyc = mod(uTime * 0.45, 2.6);
  vec2 typed = vec2(${g(PX)} + ${g(TYPE_W)} * min(fract(min(cyc, 1.999)) + step(1.999, cyc), 1.0), ${g(PY)} + ${g(OUT_DY)} * step(1.0, cyc));
  if (kind < 0.5) {                 // the frame: a light runs round it while Linux starts
    float d = abs(fract(uTime * 0.3) - seed); d = min(d, 1.0 - d);
    float lit = exp(-d * d * 160.0);
    a = mix(0.6, 0.14 + 0.82 * lit, uBoot); vTint = uBoot * lit; s = 1.5 + uBoot * lit * 0.9;
  } else if (kind < 1.5) {          // the title bar's dots and the lines of text
    float order = step(${g(PY + OUT_DY / 2)}, aData.y) + (aData.x - ${g(PX)}) / ${g(TYPE_W)};
    float shown = step(order, cyc);
    float fresh = shown * exp(-(cyc - order) * 6.0);
    a = mix(mix(0.42, 0.1, uBoot), 0.12 + 0.68 * shown, uStart); vTint = uStart * fresh; s = 1.5 + uStart * fresh * 0.6;
  } else if (kind < 2.5) {          // the cursor: blinks once Linux is up, holds while downloading
    float blink = step(0.45, fract(uTime * 0.9));
    a = 0.9 * (1.0 - uBoot) * mix(blink, 1.0, max(uLoad, uStart)); vTint = 1.0; s = 1.7;
    p += (typed - vec2(${g(CUR_X)}, ${g(PY)})) * uSize * uStart;   // rides the typing
  } else if (kind < 3.5) {          // the bar: its track, filled to the download, a glint along the fill
    float filled = step(seed, uProgress) * (1.0 - unknown);
    float swept = unknown * smoothstep(0.1, 0.0, abs(seed - sweep));
    float gd = (seed - fract(uTime * 0.35) * uProgress) * 28.0;   // (pow() is undefined for a negative base)
    float glint = filled * exp(-gd * gd);
    a = uLoad * (0.14 + 0.72 * max(filled, swept) + 0.14 * glint); vTint = max(filled, swept); s = 1.6 + 0.5 * glint;
  } else if (kind < 4.5) {          // the stream: points fall in from above to the bar's head
    float t = fract(uTime * 0.5 + seed);
    vec2 from = vec2(0.06 + 0.88 * fract(seed * 7.31), -0.08) * uSize;
    vec2 to = vec2(${g(BAR_X)} + ${g(BAR_W)} * head, ${g(BAR_Y)}) * uSize;
    vec2 c = vec2(mix(from.x, to.x, 0.7), ${g(BAR_Y * 0.4)} * uSize.y);
    p = mix(mix(from, c, t), mix(c, to, t), t);
    a = uLoad * 0.75 * sin(3.14159 * t); vTint = 1.0; s = 1.3 + fract(seed * 3.7) * 0.8;
  } else {                          // a still field behind
    p += vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + seed * 4.0)) * 3.0; a = 0.09; s = 1.2;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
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

type Add = (x: number, y: number, seed: number) => void;
/** Evenly spaced points along a segment, one per `step` of the picture's height; seed from `seedOf(u)`. */
function line(add: Add, x0: number, y0: number, x1: number, y1: number, step: number, rand: () => number, seedOf: (u: number) => number = () => rand()) {
  const n = Math.max(2, Math.round(Math.hypot((x1 - x0) * ASPECT, y1 - y0) / step));
  for (let i = 0; i <= n; i++) {
    const u = Math.min(1, Math.max(0, (i + (rand() - 0.5) * 0.35) / n));
    add(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, seedOf(u));
  }
}
/** A filled dot of points, `r` in the picture's height. */
function dot(add: Add, cx: number, cy: number, r: number, n: number, rand: () => number) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
    add(cx + (Math.cos(a) * d) / ASPECT, cy + Math.sin(a) * d, rand());
  }
}

function points(dark: boolean) {
  const rand = mulberry(0x7e57);
  const data: number[] = [];
  const as = (kind: number): Add => (x, y, seed) => data.push(x, y, kind, seed);
  const STEP = 0.011;
  // The frame, clockwise from the top left; each point's seed is how far round it is, for the light.
  const [x, y, w, h] = WIN;
  const sides = [w * ASPECT, h, w * ASPECT, h], round = sides.reduce((a, b) => a + b, 0);
  const corners: Array<[number, number]> = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  let along = 0;
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = corners[i]!, [x1, y1] = corners[i + 1]!, start = along, len = sides[i]!;
    line(as(FRAME), x0, y0, x1, y1, STEP, rand, (u) => (start + u * len) / round);
    along += len;
  }
  const bar = y + h * 0.17;
  line(as(FRAME), x, bar, x + w, bar, STEP, rand, (u) => (u * w * ASPECT) / round); // under the title
  for (let i = 0; i < 3; i++) dot(as(TEXT), x + w * 0.05 + i * w * 0.045, y + h * 0.085, 0.022, 10, rand);
  // A prompt (a chevron), a command typed after it, and a line of output under it.
  const py = PY, px = PX;
  line(as(TEXT), px, py - 0.04, px + 0.018, py, STEP * 0.8, rand);
  line(as(TEXT), px + 0.018, py, px, py + 0.04, STEP * 0.8, rand);
  line(as(TEXT), px + 0.04, py, px + 0.22, py, STEP * 1.5, rand);
  line(as(TEXT), px, py + OUT_DY, px + TYPE_W, py + OUT_DY, STEP * 1.7, rand);
  // The cursor: a small block of points after the command.
  for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) as(CURSOR)(CUR_X + i * 0.0045, py - 0.035 + j * 0.0115, rand());
  // The bar: three rows; each point's seed is how far along the bar it is.
  for (const dy of [-0.016, 0, 0.016]) line(as(BAR), BAR_X, BAR_Y + dy, BAR_X + BAR_W, BAR_Y + dy, 0.009, rand, (u) => u);
  for (let i = 0; i < 70; i++) as(STREAM)(0, 0, rand());
  // A faint field behind glows on dark; on light it reads as dust.
  if (dark) for (let i = 0; i < 110; i++) as(FIELD)(rand(), rand(), rand());
  return new Float32Array(data);
}

export function createHarnessScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; phase: WaitPhase; progress: number }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const data = points(opts.dark);
  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(data, 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const target = { boot: 0, load: 0, start: 0, progress: 0 };
  const aim = (phase: WaitPhase, progress: number) => {
    target.boot = phase === "boot" ? 1 : 0;
    target.load = phase === "load" ? 1 : 0;
    target.start = phase === "start" ? 1 : 0;
    target.progress = phase === "load" ? Math.min(1, Math.max(0, progress)) : 0;
  };
  aim(opts.phase, opts.progress);
  const uniforms = {
    // A still picture shows the light partway round the frame, the cursor on.
    uTime: { value: opts.still ? 0.9 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uBoot: { value: target.boot }, uLoad: { value: target.load }, uStart: { value: target.start }, uProgress: { value: target.progress },
    // On light, the tokens' exact colours (the shader writes them to the canvas as they are).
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
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uSize.value = [w, h];
    if (opts.still) draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  // Eases each uniform toward its target, so phases cross-fade and the bar fills smoothly.
  const ease = (u: { value: number }, to: number, k: number) => { u.value += (to - u.value) * k; };
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    const k = Math.min(1, dt * 4);
    ease(uniforms.uBoot, target.boot, k);
    ease(uniforms.uLoad, target.load, k);
    ease(uniforms.uStart, target.start, k);
    // A download that starts again (or a new number below the last) jumps back rather than easing down.
    if (target.progress < uniforms.uProgress.value) uniforms.uProgress.value = target.progress;
    else ease(uniforms.uProgress, target.progress, k);
    draw();
  }, { still: opts.still });
  if (opts.still) draw();
  return {
    set(phase: WaitPhase, progress: number) {
      aim(phase, progress);
      if (!opts.still) return;
      uniforms.uBoot.value = target.boot; uniforms.uLoad.value = target.load; uniforms.uStart.value = target.start; uniforms.uProgress.value = target.progress;
      draw();
    },
    dispose() {
      loop.dispose();
      watch.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
