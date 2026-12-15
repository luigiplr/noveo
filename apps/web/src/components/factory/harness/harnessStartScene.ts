// The CLI pane while its CLI starts (between the spawn and the first thing it prints), built the
// way the pane's boot mark is (paneField.ts): points drift in a loose field, then settle onto the
// harness's logo one after another in a diagonal sweep, as if it were being drawn, laid on an even
// dot grid with its edge a little brighter so the shape reads. "Starting pi" then types out under it
// in points, three dots pulsing after it. Once the logo is built, a band of light sweeps across it
// now and then, each point stirring and turning the agent's blue as it passes, so a slow start never looks
// stuck; a faint field keeps drifting round it in the dark. When the CLI prints, leave() blows the
// points outward and fades them, then calls back so the overlay can go. One THREE.Points draw call
// with the motion in the shader; the targets are laid out once, around the centre in design px, so
// a resize only moves the centre and the scale.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { textPoints } from "../panePoints";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

const LOGO = 0, EDGE = 1, TEXT = 2, DOT = 3, FIELD = 6; // DOT + i for the i-th dot
/** The logo's size, and where it and the words sit, in design px around the centre. */
const L0 = 88, LOGO_Y = -26, TEXT_Y = LOGO_Y + L0 / 2 + 32, TEXT_PX = 15;
/** The logo's dot grid: this far apart, in design px. */
const GRID = 3.4;
/** Seconds for the whole build, logo then words. */
const BUILD_S = 2.2;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uCenter;
uniform float uScale;
uniform float uIn;    // the build, 0..1.1: a point settles as it passes the point's threshold
uniform float uOut;   // 0..1: leaving
uniform float uStir;  // 1 unless motion is reduced: the sweeps of light
uniform float uLight; // 1 on the light theme
attribute vec4 aData; // target x, y (design px from the centre), kind, seed
attribute vec4 aFrom; // where it drifts before it settles (x, y), its threshold, its phase
varying float vAlpha;
varying float vLogo;
varying float vTint;
vec2 wander(float t, float ph) {
  return vec2(sin(t + ph) + 0.5 * sin(1.7 * t + 2.0 * ph), cos(0.8 * t + 1.3 * ph) + 0.5 * cos(1.3 * t + ph));
}
void main() {
  float kind = aData.z, seed = aData.w;
  vec2 tgt = aData.xy;
  vec2 drift = aFrom.xy + wander(uTime * 0.35, aFrom.w) * 16.0;
  float c = smoothstep(aFrom.z - 0.16, aFrom.z + 0.02, uIn);
  c = c * c * (3.0 - 2.0 * c);
  vec2 shim = vec2(sin(uTime * 1.3 + seed * 7.0), cos(uTime * 1.1 + seed * 5.0)) * (1.0 - 0.7 * uLight);
  // Before it settles, a point is part of the drifting field.
  float a = (0.16 + 0.12 * seed) * (1.0 - 0.4 * uLight); float s = 1.1 + 1.0 * seed; vTint = 0.0; vLogo = 0.0;
  vec2 q = drift;
  if (kind < 1.5) {                 // the logo: its grid, the edge brighter, swept by bands of light once built
    float edge = step(0.5, kind);
    // One band at a time: it crosses the logo diagonally (u runs about -1..1 over it), then waits
    // off its edge for a beat before the next pass.
    float u = (tgt.x * 0.8 + (tgt.y - ${LOGO_Y.toFixed(1)}) * 0.45) / ${(L0 * 0.62).toFixed(1)};
    float pos = fract(uTime * 0.38) * 3.4 - 1.5;
    float sweep = exp(-pow((u - pos) * 3.2, 2.0)) * c * uStir;
    q = mix(drift, tgt + shim * (0.3 + 0.9 * sweep), c);
    a = mix(a, mix(0.82, 1.0, edge) * (1.0 - 0.2 * sweep) + 0.12 * sweep, c);
    s = mix(s, mix(2.3, 2.5, edge) * (1.0 + 0.3 * sweep), c);
    vTint = 0.75 * sweep; vLogo = 1.0;
  } else if (kind < 2.5) {          // the words: still on their grid once typed, so they stay sharp
    q = mix(drift, tgt, c);
    a = mix(a, 0.9, c); s = mix(s, 1.5, c);
  } else if (kind < 5.5) {          // the dots, one after another
    float i = kind - ${DOT.toFixed(1)};
    q = mix(drift, tgt, c);
    a = mix(a, 0.25 + 0.75 * pow(max(0.0, sin(uTime * 3.6 - i * 1.05)), 2.0), c); s = mix(s, 1.7, c);
  } else {                          // the field round it, in the dark only
    a *= (1.0 - uLight) * 0.6;
  }
  vec2 away = q - vec2(0.0, ${LOGO_Y.toFixed(1)}) + vec2(seed - 0.5, 0.5 - seed) * 8.0;
  q += normalize(away + vec2(0.001)) * uOut * uOut * (140.0 + 240.0 * seed);
  vAlpha = a * (1.0 - uOut);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(uCenter + q * uScale, 0.0, 1.0);
  gl_PointSize = s * uDpr * clamp(sqrt(uScale), 0.85, 1.2);
}`;

const FRAG = /* glsl */ `
uniform vec3 uLogoColor;
uniform vec3 uTextColor;
uniform vec3 uAccent;
varying float vAlpha;
varying float vLogo;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  vec3 base = mix(uTextColor, uLogoColor, vLogo);
  gl_FragColor = vec4(mix(base, uAccent, clamp(vTint, 0.0, 1.0)), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

/**
 * The fill of an SVG path in a 24 × 24 box as an even dot grid, rasterised by the browser, in
 * design px around (0, LOGO_Y): [x, y, edge], edge when a neighbouring cell is outside the shape.
 */
function logoPoints(d: string): [number, number, boolean][] {
  const S = 8, W = 24 * S;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = W;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(S, S);
  ctx.fill(new Path2D(d));
  const data = ctx.getImageData(0, 0, W, W).data;
  const cells = Math.round(L0 / GRID);
  const inside = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= cells || j >= cells) return false;
    const x = Math.floor(((i + 0.5) / cells) * W), y = Math.floor(((j + 0.5) / cells) * W);
    return data[(y * W + x) * 4 + 3]! >= 128;
  };
  const out: [number, number, boolean][] = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    if (!inside(i, j)) continue;
    const edge = !inside(i - 1, j) || !inside(i + 1, j) || !inside(i, j - 1) || !inside(i, j + 1);
    out.push([((i + 0.5) / cells) * L0 - L0 / 2, ((j + 0.5) / cells) * L0 - L0 / 2 + LOGO_Y, edge]);
  }
  return out;
}

export type StartScene = { leave(done: () => void): void; dispose(): void };

export function createStartScene(container: HTMLElement, opts: { still: boolean; dark: boolean; logo: string; logoColor: string; textColor: string; accent: string; text: string }): StartScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x9157);
  const data: number[] = [], from: number[] = [];
  /** A point that drifts in the field round the picture until the build passes `at`, then settles on (x, y). */
  const add = (x: number, y: number, kind: number, at: number) => {
    data.push(x, y, kind, rand());
    from.push((rand() - 0.5) * 520, LOGO_Y + (rand() - 0.5) * 380, at, rand() * Math.PI * 2);
  };
  // The logo builds in a diagonal sweep, top left to bottom right, over the first half of the build.
  for (const [x, y, edge] of logoPoints(opts.logo)) {
    const u = ((x + L0 / 2) / L0) * 0.65 + ((y - LOGO_Y + L0 / 2) / L0) * 0.35;
    add(x, y, edge ? EDGE : LOGO, 0.08 + 0.5 * u + (rand() - 0.5) * 0.06);
  }
  // Then the words type out, left to right, dense enough to read as type.
  const words = textPoints(opts.text, { x: -8, y: TEXT_Y, px: TEXT_PX, align: "center" }, Math.min(1600, 90 * opts.text.length), rand);
  const left = words.reduce((m, [x]) => Math.min(m, x), Infinity), right = words.reduce((m, [x]) => Math.max(m, x), -Infinity);
  for (const [x, y] of words) add(x, y, TEXT, 0.62 + 0.3 * ((x - left) / Math.max(1, right - left)));
  // The three dots after the words, as small round clusters.
  for (let i = 0; i < 3; i++) for (let k = 0; k < 12; k++) {
    const ang = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 1.5;
    add(right + 5 + i * 6 + Math.cos(ang) * r, TEXT_Y + 4 + Math.sin(ang) * r, DOT + i, 0.93 + i * 0.02);
  }
  // The field that keeps drifting round it.
  if (opts.dark) for (let i = 0; i < 160; i++) add(0, 0, FIELD, 9);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("aFrom", new BufferAttribute(new Float32Array(from), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    uTime: { value: 0 }, uDpr: { value: dpr }, uCenter: { value: [0, 0] as [number, number] }, uScale: { value: 1 },
    uIn: { value: opts.still ? 1.1 : 0 }, uOut: { value: 0 }, uStir: { value: opts.still ? 0 : 1 }, uLight: { value: opts.dark ? 0 : 1 },
    uLogoColor: { value: cssColor(opts.logoColor, !opts.dark) }, uTextColor: { value: cssColor(opts.textColor, !opts.dark) }, uAccent: { value: cssColor(opts.accent, !opts.dark) },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let w = 0, h = 0;
  const draw = () => { if (w && h) renderer.render(scene, camera); };
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uCenter.value = [w / 2, h / 2];
    uniforms.uScale.value = Math.min(1.35, Math.max(0.7, Math.min(w, h) / 420));
    if (opts.still) draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  let leaving: (() => void) | null = null;
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    uniforms.uIn.value = Math.min(1.1, uniforms.uIn.value + dt / BUILD_S);
    if (leaving) {
      uniforms.uOut.value = Math.min(1, uniforms.uOut.value + dt / 0.55);
      if (uniforms.uOut.value >= 1) { const done = leaving; leaving = null; done(); }
    }
    draw();
  }, { still: opts.still });
  if (opts.still) draw();

  return {
    leave(done) {
      // A still picture (reduced motion) or one off screen just goes.
      if (opts.still || !w) { done(); return; }
      leaving = done;
      loop.wake();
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
