// While Linux boots, a field of points drifts in the panel and condenses into Noveo's mark
// (the Arch: an n and a dot) as the boot gets further. One
// THREE.Points draw call; every point's motion is computed in the vertex shader from
// its seed, so a frame costs the GPU little and the CPU almost nothing. This module is
// imported only when the boot screen shows (it pulls in three).
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  LinearSRGBColorSpace,
  NormalBlending,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
} from "three";
import { borrowRenderer } from "./paneGl";

export type VoidScene = {
  /** Boot progress, 0..1: how much of the mark has formed. Eased toward on every frame. */
  setProgress(p: number): void;
  /** Where the mark sits, in CSS pixels relative to the container: its centre and radius. */
  setAnchor(x: number, y: number, r: number): void;
  /** Colours for the current theme (CSS colours). */
  setColors(fg: string, accent: string, dark: boolean): void;
  dispose(): void;
};

const VERT = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uDpr;
uniform vec2 uCenter;
uniform float uRadius;
uniform vec2 uHalf;
uniform float uLight;     // 1 on the light theme: the drifting field nearly gone, the mark in firmer, larger points
attribute vec2 aTarget;   // a point of the mark, in mark units (ring radius 1)
attribute vec3 aStart;    // where it drifts in the void, in half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: when it condenses (0..1), y: phase, z: drift speed, w: size and arc side
attribute float aTint;
varying float vAlpha;
varying float vTint;
varying float vDot;
varying float vGlow;

void main() {
  // Each point condenses once the boot passes its threshold, over a short window.
  float a = smoothstep(aSeed.x - 0.16, aSeed.x + 0.02, uProgress);
  a = a * a * (3.0 - 2.0 * a);

  // Drift: slow wandering about its start, deeper points move less (parallax).
  float t = uTime * aSeed.z;
  float depth = 0.45 + 0.55 * aStart.z;
  vec2 wander = vec2(sin(t + aSeed.y) + 0.5 * sin(1.7 * t + 2.0 * aSeed.y), cos(0.8 * t + 1.3 * aSeed.y) + 0.5 * cos(1.3 * t + aSeed.y));
  // A faint swirl toward the mark, stronger as the boot goes on.
  vec2 start = aStart.xy * uHalf;
  vec2 toward = uCenter - start;
  float ang = uTime * 0.03 * depth + uProgress * 0.6;
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 drift = uCenter + rot * (start - uCenter) + wander * 18.0 * depth + toward * 0.18 * uProgress;

  // On the mark: held in place with a breath of shimmer.
  vec2 target = uCenter + aTarget * uRadius + vec2(sin(uTime * 1.3 + aSeed.y * 7.0), cos(uTime * 1.1 + aSeed.y * 5.0)) * mix(0.9, 0.3, uLight);

  // The trip there bows to one side, so points arrive on arcs rather than straight lines.
  vec2 d = target - drift;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 pos = mix(drift, target, a) + side * sin(a * 3.14159) * length(d) * 0.22 * (aSeed.w - 0.5);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  // The dot (aTint 1) draws a smaller core in a halo: its sprite is a little larger to hold the glow.
  vDot = step(0.75, aTint) * a;
  float size = mix(0.9 + 1.4 * fract(aSeed.w * 7.0), mix(2.4, 2.0, uLight) * mix(1.0, 1.35, vDot), a) * mix(0.75, 1.0, depth);
  // A slow wave of light through the dot, across it and around.
  float wave = 0.5 + 0.5 * sin(uTime * 1.9 - (pos.x * 0.21 + pos.y * 0.13) + aSeed.y * 1.5);
  vGlow = vDot * wave * wave;
  gl_PointSize = size * uDpr;
  // On light, grey specks drifting over a pale ground read as dirt: they come in faint and firm up on the mark.
  vAlpha = mix((0.16 + 0.3 * depth) * (1.0 - 0.85 * uLight), mix(0.92, 0.78, uLight), a);
  // aTint: 1 on the dot, 0.5 on the few arch points that glint blue on dark (on light the blue stays on the dot).
  vTint = aTint > 0.75 ? 1.0 : step(0.25, aTint) * (1.0 - uLight);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uOpacity;
uniform float uLight;
varying float vAlpha;
varying float vTint;
varying float vDot;
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;

  // The mark's dot (vDot): a small bright core in a soft halo, lit by the wave passing through it (vGlow),
  // a touch lighter and more violet where the wave is. Every other point: the plain round one.
  float core = 1.0 - smoothstep(mix(0.15, 0.22, uLight), 0.5, d); // edges in order: reversed ones are undefined in GLSL
  float spark = (1.0 - smoothstep(0.08, 0.26, d)) * (0.7 + 0.3 * vGlow);
  float halo = (1.0 - smoothstep(0.0, 0.5, d)) * (0.14 + 0.3 * vGlow) * (1.0 - 0.4 * uLight);
  float shape = mix(core, max(spark, halo), vDot);
  vec3 accent = mix(uAccent, min(uAccent * vec3(1.06, 0.92, 1.28) + 0.1, 1.0), vGlow * vDot);
  gl_FragColor = vec4(mix(uColor, accent, vTint), shape * vAlpha * uOpacity);
}`;

/**
 * The mark, as in App.tsx's <Mark> (the Arch, on a 64 grid): a lowercase n as one stroke, M14 52
 * V30 a14 14 0 0 1 28 0 v22, 6 wide with round caps, and a dot of r 5 at (52,16). Points come back
 * in units of 17, y up, centred on the n (x 28, the arch's middle; y 32): the n sits over the word
 * beneath it and the dot hangs off to its upper right. Centred on the grid (x 32), the n stood 4
 * units left of the word.
 */
const ARCH = { left: 14, right: 42, foot: 52, shoulder: 30, cx: 28, r: 14, dot: { x: 52, y: 16, r: 5 } };
const STROKE = 6;
const LEG = ARCH.foot - ARCH.shoulder;
const ARC = Math.PI * ARCH.r;
// The dot weighs its area over the stroke's width, so it is as dense as the stroke.
const DOT = (Math.PI * ARCH.dot.r ** 2) / STROKE;
const to = (x: number, y: number): [number, number] => [(x - ARCH.cx) / 17, (32 - y) / 17];

/** A point of the mark, by length along the stroke (the dot by area), and whether it is on the dot. */
export function markPoint(rand: () => number): [number, number, boolean] {
  const pick = rand() * (LEG * 2 + ARC + DOT);
  const across = (rand() + rand() + rand() - 1.5) / 1.5 * STROKE * 0.5; // denser at the stroke's middle
  if (pick < LEG * 2) {
    // A leg, from the shoulder down to its round-capped foot.
    const x = pick < LEG ? ARCH.left : ARCH.right;
    const cap = rand() < 0.12 ? rand() * STROKE * 0.4 : 0;
    return [...to(x + across, ARCH.shoulder + rand() * LEG + cap), false];
  }
  if (pick < LEG * 2 + ARC) {
    // The arch over the top, left shoulder to right.
    const t = Math.PI * (1 + rand());
    const r = ARCH.r + across;
    return [...to(ARCH.cx + Math.cos(t) * r, ARCH.shoulder + Math.sin(t) * r), false];
  }
  const t = rand() * 2 * Math.PI, r = ARCH.dot.r * Math.sqrt(rand());
  return [...to(ARCH.dot.x + Math.cos(t) * r, ARCH.dot.y + Math.sin(t) * r), true];
}

/** A seeded random, so the field looks the same on every boot. */
export function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let probe: CanvasRenderingContext2D | null = null;
/** A CSS colour (oklch included) as a three.js Color, read back through a canvas. */
/**
 * A CSS colour for a shader uniform. The scenes' ShaderMaterials write their colour straight to
 * the canvas, with no linear-to-sRGB step, so a colour converted to linear comes out darker and
 * deeper (--agent turns navy). `exact` keeps the sRGB values, so the canvas shows the token as
 * CSS does: light uses it. Dark keeps the converted colours its additive glow was tuned with.
 */
export function cssColor(css: string, exact = false): Color {
  // One 1×1 canvas for every scene's theme change, not a new one per colour.
  const c = (probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!);
  c.clearRect(0, 0, 1, 1);
  c.fillStyle = "#000"; // a fresh canvas's default, kept when `css` doesn't parse
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const px = c.getImageData(0, 0, 1, 1).data;
  const r = px[0]!, g = px[1]!, b = px[2]!;
  return new Color().setRGB(r / 255, g / 255, b / 255, exact ? LinearSRGBColorSpace : "srgb");
}

export function createVoidScene(container: HTMLElement, opts: { count?: number } = {}): VoidScene {
  // The pane's one WebGL context (paneGl.ts): the pane's other states take it over from here.
  let revoked = false;
  const lease = borrowRenderer(container, () => { revoked = true; alive = false; pause(); ro.disconnect(); io.disconnect(); }, "boot");
  const renderer = lease.renderer;

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, -10, 10);
  const count = opts.count ?? 2800;
  const rand = mulberry(0x0f0f);
  const target = new Float32Array(count * 2);
  const start = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  const tint = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, dot] = markPoint(rand);
    // The camera's y points down: flip the mark so its dot sits top right.
    target.set([x, -y], i * 2);
    // Start anywhere in the panel (0..2 in half-viewport units), a little beyond its edges too.
    start.set([rand() * 2.2 - 0.1, rand() * 2.2 - 0.1, rand()], i * 3);
    // Thresholds: a few points form the mark early, most of it while the kernel boots.
    seed.set([Math.pow(rand(), 0.85) * 0.92 + 0.04, rand() * 6.283, 0.08 + rand() * 0.22, rand()], i * 4);
    tint[i] = dot ? 1 : rand() < 0.05 ? 0.5 : 0; // the dot in the accent, as in the colour mark
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("aTarget", new BufferAttribute(target, 2));
  geometry.setAttribute("aStart", new BufferAttribute(start, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aTint", new BufferAttribute(tint, 1));
  // Positions are computed in the shader: a dummy attribute for the draw count, and no culling.
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.boundingSphere = null;

  const uniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uDpr: { value: 1 },
    uCenter: { value: [0, 0] as [number, number] },
    uRadius: { value: 60 },
    uHalf: { value: [1, 1] as [number, number] },
    uColor: { value: new Color(0x222222) },
    uAccent: { value: new Color(0x3b6ff5) },
    uOpacity: { value: 0 },
    uLight: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let goal = 0;
  let w = 0, h = 0;
  let anchor: [number, number, number] | null = null;
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (revoked || !nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uDpr.value = dpr;
    // CSS pixels, origin at the top left, y down: the same space as the DOM anchor.
    camera.left = 0; camera.right = w; camera.top = 0; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uHalf.value = [w / 2, h / 2];
    place();
  };
  const place = () => {
    const [x, y, r] = anchor ?? [w / 2, h * 0.36, Math.min(w, h) * 0.12];
    uniforms.uCenter.value = [x, y];
    uniforms.uRadius.value = r;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0, last = performance.now(), acc = 0, alive = true, onScreen = true;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    // At most ~60 fps on fast displays.
    acc += dt; last = now;
    if (acc < 1 / 62) return;
    const step = acc; acc = 0;
    if (!w || !h) return;
    uniforms.uTime.value += step;
    uniforms.uProgress.value += (goal - uniforms.uProgress.value) * (1 - Math.exp(-step * 1.6));
    uniforms.uOpacity.value += (1 - uniforms.uOpacity.value) * (1 - Math.exp(-step * 2.5));
    renderer.render(scene, camera);
  };
  const run = () => { if (alive && !raf && onScreen && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.visibilityState === "visible" ? run() : pause());
  document.addEventListener("visibilitychange", onVis);
  // The pane can be out of sight while Linux boots (the Linux tab, the other pane fullscreen): no frames then.
  const io = new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); if (onScreen) run(); else pause(); });
  io.observe(container);
  run();

  return {
    setProgress(p) { goal = Math.max(goal, Math.min(1, p)); },
    setAnchor(x, y, r) { anchor = [x, y, r]; place(); },
    setColors(fg, accent, dark) {
      uniforms.uColor.value.copy(cssColor(fg, !dark));
      uniforms.uAccent.value.copy(cssColor(accent, !dark));
      // On dark, overlapping points add up to light; on light, they layer as ink.
      material.blending = dark ? AdditiveBlending : NormalBlending;
      uniforms.uLight.value = dark ? 0 : 1;
      material.needsUpdate = true;
    },
    dispose() {
      alive = false;
      pause();
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      io.disconnect();
      geometry.dispose();
      material.dispose();
      lease.release();
    },
  };
}
