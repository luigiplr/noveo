// The chosen stack's logo in points: New project's picture (wp/NewProjectDialog.tsx) and the
// welcome's "What are we building today?" (welcomeScene.ts). A scatter gathers into it when it first
// shows; picking another stack sends every point from its place in the old logo to one in the
// new, on a slight arc, and some of them take the stack's own colour. One THREE.Points draw call,
// the motion in the shader; the logos are sampled from their simple-icons paths on a small canvas.
// createStackLayer is the picture alone, for a renderer that already exists (the welcome's);
// createStackScene gives it a renderer of its own, made with the dialog and let go with it, and
// the shared frame loop (sceneLoop.ts) draws it at 30 fps, only while it can be seen.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "./sceneLoop";
import { cssColor, mulberry } from "./voidField";

const VERT = /* glsl */ `
uniform float uTime;
uniform float uAt;
uniform float uDpr;
uniform vec2 uSize;
uniform float uScale;   // the logo's size, as a share of the picture's shorter side's half
uniform float uCenter;  // where its middle sits, from the top, as a share of the height
attribute vec2 aFrom;   // where it was (the last logo, or the scatter), in units of the logo's size
attribute vec2 aTo;     // where it goes
attribute vec2 aSeed;   // x: order and swirl, y: which points take the brand colour
varying float vAlpha;
varying float vBrand;
void main() {
  float k = min(uSize.x, uSize.y) * 0.5 * uScale;
  vec2 c = uSize * vec2(0.5, uCenter);
  // Each point a little after the last, eased, on an arc that bows to one side.
  float g = clamp((uTime - uAt - fract(aSeed.x * 7.3) * 0.35) / 0.85, 0.0, 1.0);
  g = g * g * (3.0 - 2.0 * g);
  vec2 d = aTo - aFrom;
  vec2 side = vec2(-d.y, d.x) * (fract(aSeed.x * 3.7) - 0.5) * 0.9;
  vec2 p = mix(aFrom, aTo, g) + side * sin(g * 3.14159);
  vec2 drift = vec2(sin(uTime * 0.7 + aSeed.x * 40.0), cos(uTime * 0.6 + aSeed.x * 31.0)) * 0.004;
  // A band of light down the logo every few seconds.
  float band = exp(-pow((aTo.y - (fract(uTime * 0.18) * 2.4 - 1.2)) / 0.12, 2.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(c + (p + drift) * k, 0.0, 1.0);
  gl_PointSize = (1.7 + 0.8 * band * g) * uDpr;
  vAlpha = (0.5 + 0.35 * band) * (0.35 + 0.65 * g);
  vBrand = step(0.7, aSeed.y);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uBrand;
uniform float uOpacity;
varying float vAlpha;
varying float vBrand;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(uColor, uBrand, vBrand), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha * uOpacity);
}`;

const N = 2200;
const GRID = 160;

/** `N` points inside a simple-icons path (24×24), centred, in units of the logo's size, y down. */
function sample(path: string, rand: () => number): Float32Array {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = GRID;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(GRID / 24, GRID / 24);
  ctx.fill(new Path2D(path));
  const data = ctx.getImageData(0, 0, GRID, GRID).data;
  const inside: number[] = [];
  for (let i = 0; i < GRID * GRID; i++) if (data[i * 4 + 3]! > 128) inside.push(i);
  const out = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const at = inside.length ? inside[Math.floor(rand() * inside.length)]! : 0;
    out[i * 2] = ((at % GRID) + rand()) / GRID - 0.5;
    out[i * 2 + 1] = (Math.floor(at / GRID) + rand()) / GRID - 0.5;
  }
  return out;
}

/** A brand colour that reads on this ground: too dark on dark (Next.js is black) falls back to the text. */
function brandOn(hex: string, fg: Color, dark: boolean): Color {
  const c = new Color(hex);
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return (dark ? l < 0.12 : l > 0.85) ? fg.clone() : c;
}

type Mark = { path: string; hex: string };

/** The picture without a renderer: its scene and camera, sized and timed by whoever draws it. */
export type StackLayer = {
  scene: Scene;
  camera: OrthographicCamera;
  /** The drawing's size in CSS px, and the device pixel ratio it is drawn at. */
  setSize(w: number, h: number, dpr: number): void;
  /** Moves time on by `dt` seconds. */
  tick(dt: number): void;
  show(mark: Mark): void;
  setColors(fg: string, dark: boolean): void;
  setOpacity(a: number): void;
  /** The logo's size (1: half the shorter side) and its middle's height (0.47 unless set), for a frame drawn round it. */
  setPlace(scale: number, center: number): void;
  dispose(): void;
};

export function createStackLayer(opts: { still: boolean; dark: boolean; fg: string; mark: Mark }): StackLayer {
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);
  const rand = mulberry(0x57ac);
  // It opens from a loose scatter across the picture.
  const scatter = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) scatter.set([(rand() - 0.5) * 1.9, (rand() - 0.5) * 1.6], i * 2);
  const seeds = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) seeds.set([rand(), rand()], i * 2);
  const fromAttr = new BufferAttribute(scatter, 2);
  const toAttr = new BufferAttribute(sample(opts.mark.path, rand), 2);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aFrom", fromAttr);
  geometry.setAttribute("aTo", toAttr);
  geometry.setAttribute("aSeed", new BufferAttribute(seeds, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
  let fg = cssColor(opts.fg), dark = opts.dark, hex = opts.mark.hex;
  const uniforms = {
    uTime: { value: 0 }, uAt: { value: opts.still ? -10 : 0.1 }, uDpr: { value: 1 }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: fg }, uBrand: { value: brandOn(hex, fg, dark) }, uOpacity: { value: 1 }, uScale: { value: 1 }, uCenter: { value: 0.47 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  return {
    scene,
    camera,
    setSize(w, h, dpr) {
      camera.right = w; camera.bottom = h;
      camera.updateProjectionMatrix();
      uniforms.uSize.value = [w, h];
      uniforms.uDpr.value = dpr;
    },
    tick(dt) { uniforms.uTime.value += dt; },
    show(mark) {
      // From wherever the last logo's points were headed to the new logo's.
      fromAttr.array.set(toAttr.array);
      toAttr.array.set(sample(mark.path, rand));
      fromAttr.needsUpdate = toAttr.needsUpdate = true;
      hex = mark.hex;
      uniforms.uBrand.value = brandOn(hex, fg, dark);
      uniforms.uAt.value = opts.still ? -10 : uniforms.uTime.value;
    },
    setColors(fgCss, isDark) {
      fg = cssColor(fgCss);
      dark = isDark;
      uniforms.uColor.value = fg;
      uniforms.uBrand.value = brandOn(hex, fg, dark);
      material.blending = dark ? AdditiveBlending : NormalBlending;
      material.needsUpdate = true;
    },
    setOpacity(a) { uniforms.uOpacity.value = a; },
    setPlace(scale, center) { uniforms.uScale.value = scale; uniforms.uCenter.value = center; },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export type StackScene = { show(mark: Mark, place?: Place): void; dispose(): void };
type Place = { scale: number; center: number };

/** `place`: where the logo sits, for a device drawn round it (WelcomeBuild.tsx PLACE). */
export function createStackScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; mark: Mark; place?: Place }): StackScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const layer = createStackLayer(opts);
  if (opts.place) layer.setPlace(opts.place.scale, opts.place.center);

  let w = 0, h = 0;
  const draw = () => { if (w && h) renderer.render(layer.scene, layer.camera); };
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    layer.setSize(w, h, dpr);
    draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  const loop = sceneLoop(container, (dt) => { layer.tick(dt); draw(); }, { still: opts.still });
  if (opts.still) draw();

  return {
    show(mark, place) {
      if (place) layer.setPlace(place.scale, place.center);
      layer.show(mark);
      if (opts.still) draw(); else loop.wake();
    },
    dispose() {
      loop.dispose();
      watch.disconnect();
      layer.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
