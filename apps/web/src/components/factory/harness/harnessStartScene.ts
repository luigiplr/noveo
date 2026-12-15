// The CLI pane while its CLI starts (between the spawn and the first thing it prints): the
// harness's own logo gathers out of scattered points, with "Starting pi" under it in points and
// three dots pulsing one after another. A light sweeps across the logo while it waits; when the
// CLI prints, leave() blows the points outward and fades them, then calls back so the overlay can
// go. One THREE.Points draw call with the motion in the shader; the targets are laid out once,
// around the centre in design px, so a resize only moves the centre and the scale.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { textPoints } from "../panePoints";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

const LOGO = 0, TEXT = 1, DOT = 2; // DOT + i for the i-th dot
/** The logo's size, and where it and the words sit, in design px around the centre. */
const L0 = 96, LOGO_Y = -30, TEXT_Y = LOGO_Y + L0 / 2 + 34, TEXT_PX = 15;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uCenter;
uniform float uScale;
uniform float uIn;    // 0..1: gathering, eased on the CPU
uniform float uOut;   // 0..1: leaving
attribute vec4 aData; // target x, y (design px from the centre), kind, seed
attribute vec2 aFrom; // where it starts, scattered round the picture
varying float vAlpha;
varying float vLogo;
void main() {
  float kind = aData.z, seed = aData.w;
  vec2 tgt = aData.xy;
  float e = clamp(uIn * 1.7 - seed * 0.7, 0.0, 1.0);
  e = e * e * (3.0 - 2.0 * e);
  vec2 q = mix(aFrom, tgt, e);
  q += vec2(sin(uTime * 1.7 + seed * 40.0), cos(uTime * 1.3 + seed * 31.0)) * 0.55 * e;
  vec2 away = tgt - vec2(0.0, ${LOGO_Y.toFixed(1)}) + vec2(seed - 0.5, 0.5 - seed) * 8.0;
  q += normalize(away + vec2(0.001)) * uOut * uOut * (140.0 + 240.0 * seed);
  float a; float s;
  if (kind < 0.5) {                 // the logo, a light sweeping across it
    float band = (tgt.x + (tgt.y - ${LOGO_Y.toFixed(1)}) * 0.6) / ${L0.toFixed(1)};
    float sweep = fract(uTime * 0.32) * 2.6 - 1.3;
    a = 0.5 + 0.5 * exp(-pow((band - sweep) * 4.5, 2.0)); s = 1.7; vLogo = 1.0;
  } else if (kind < 1.5) {          // the words, a slow wave running along them
    a = 0.5 + 0.22 * sin(uTime * 2.0 - tgt.x * 0.05); s = 1.4; vLogo = 0.0;
  } else {                          // the dots, one after another
    float i = kind - ${DOT.toFixed(1)};
    a = 0.2 + 0.8 * pow(max(0.0, sin(uTime * 3.6 - i * 1.05)), 2.0); s = 1.6; vLogo = 0.0;
  }
  vAlpha = a * (0.15 + 0.85 * e) * (1.0 - uOut);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(uCenter + q * uScale, 0.0, 1.0);
  gl_PointSize = s * uDpr * clamp(sqrt(uScale), 0.85, 1.2);
}`;

const FRAG = /* glsl */ `
uniform vec3 uLogoColor;
uniform vec3 uTextColor;
varying float vAlpha;
varying float vLogo;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(uTextColor, uLogoColor, vLogo), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

/** `n` points over the fill of an SVG path in a 24 × 24 box, rasterised by the browser, in design px around (0, LOGO_Y). */
function logoPoints(d: string, n: number, rand: () => number): [number, number][] {
  const S = 8, W = 24 * S;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = W;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(S, S);
  ctx.fill(new Path2D(d));
  const data = ctx.getImageData(0, 0, W, W).data;
  const ink: number[] = [];
  for (let i = 3; i < data.length; i += 4) if (data[i]! >= 110) ink.push((i - 3) / 4);
  if (!ink.length) return [];
  for (let i = ink.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ink[i], ink[j]] = [ink[j]!, ink[i]!]; }
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const p = ink[k % ink.length]!;
    const jit = k >= ink.length ? (rand() - 0.5) * 0.8 : 0;
    out.push([((p % W) + 0.5 + jit) / W * L0 - L0 / 2, (Math.floor(p / W) + 0.5 + jit) / W * L0 - L0 / 2 + LOGO_Y]);
  }
  return out;
}

export type StartScene = { leave(done: () => void): void; dispose(): void };

export function createStartScene(container: HTMLElement, opts: { still: boolean; dark: boolean; logo: string; logoColor: string; textColor: string; text: string }): StartScene {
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
  const add = (x: number, y: number, kind: number) => {
    data.push(x, y, kind, rand());
    const ang = rand() * Math.PI * 2, r = 170 + rand() * 260;
    from.push(Math.cos(ang) * r, LOGO_Y + Math.sin(ang) * r * 0.75);
  };
  for (const [x, y] of logoPoints(opts.logo, 1100, rand)) add(x, y, LOGO);
  const words = textPoints(opts.text, { x: -6, y: TEXT_Y, px: TEXT_PX, align: "center" }, Math.min(700, 34 * opts.text.length), rand);
  for (const [x, y] of words) add(x, y, TEXT);
  // The three dots after the words, as small round clusters.
  const right = words.reduce((m, [x]) => Math.max(m, x), 0);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 12; k++) {
    const ang = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 1.5;
    add(right + 6 + i * 6 + Math.cos(ang) * r, TEXT_Y + 4 + Math.sin(ang) * r, DOT + i);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("aFrom", new BufferAttribute(new Float32Array(from), 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    uTime: { value: 0 }, uDpr: { value: dpr }, uCenter: { value: [0, 0] as [number, number] }, uScale: { value: 1 },
    uIn: { value: opts.still ? 1 : 0 }, uOut: { value: 0 },
    uLogoColor: { value: cssColor(opts.logoColor, !opts.dark) }, uTextColor: { value: cssColor(opts.textColor, !opts.dark) },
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
    uniforms.uIn.value = Math.min(1, uniforms.uIn.value + dt / 1.5);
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
