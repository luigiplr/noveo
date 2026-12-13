// "Built out of the void": while Linux boots, a field of points drifts in the panel and
// condenses into v0id's mark (∅: a ring and a slash) as the boot gets further. One
// THREE.Points draw call; every point's motion is computed in the vertex shader from
// its seed, so a frame costs the GPU little and the CPU almost nothing. This module is
// imported only when the boot screen shows (it pulls in three).
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  NormalBlending,
  OrthographicCamera,
  Points,
  Scene,
  ShaderMaterial,
} from "three";
import { borrowRenderer } from "./paneGl";
import { handoff } from "./paneHandoff";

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
attribute vec2 aTarget;   // a point of the mark, in mark units (ring radius 1)
attribute vec3 aStart;    // where it drifts in the void, in half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: when it condenses (0..1), y: phase, z: drift speed, w: size and arc side
attribute float aTint;
varying float vAlpha;
varying float vTint;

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
  vec2 target = uCenter + aTarget * uRadius + vec2(sin(uTime * 1.3 + aSeed.y * 7.0), cos(uTime * 1.1 + aSeed.y * 5.0)) * 0.9;

  // The trip there bows to one side, so points arrive on arcs rather than straight lines.
  vec2 d = target - drift;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 pos = mix(drift, target, a) + side * sin(a * 3.14159) * length(d) * 0.22 * (aSeed.w - 0.5);

  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  float size = mix(0.9 + 1.4 * fract(aSeed.w * 7.0), 2.4, a) * mix(0.75, 1.0, depth);
  gl_PointSize = size * uDpr;
  vAlpha = mix(0.16 + 0.3 * depth, 0.92, a);
  vTint = aTint;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uOpacity;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float alpha = smoothstep(0.5, 0.15, d) * vAlpha * uOpacity;
  gl_FragColor = vec4(mix(uColor, uAccent, vTint), alpha);
}`;

/** The mark, as in App.tsx's <Mark>: a circle of r 17 at (32,32) and a slash from (47.5,8.5) to (16.5,55.5), in units of r. */
const SLASH = { x0: 15.5 / 17, y0: 23.5 / 17, x1: -15.5 / 17, y1: -23.5 / 17 };
const STROKE = 6 / 17;

/** A point of the mark, by arc length: the ring takes its share, the slash the rest. */
export function markPoint(rand: () => number): [number, number] {
  const ring = 2 * Math.PI;
  const slash = Math.hypot(SLASH.x1 - SLASH.x0, SLASH.y1 - SLASH.y0);
  const across = (rand() + rand() + rand() - 1.5) / 1.5 * STROKE * 0.5; // denser at the stroke's middle
  if (rand() * (ring + slash) < ring) {
    const t = rand() * ring;
    const r = 1 + across;
    return [Math.cos(t) * r, Math.sin(t) * r];
  }
  const t = rand();
  const nx = -(SLASH.y1 - SLASH.y0) / slash, ny = (SLASH.x1 - SLASH.x0) / slash;
  // Round caps, as the SVG's stroke-linecap.
  const cap = (rand() - 0.5) * STROKE * 0.35;
  return [SLASH.x0 + (SLASH.x1 - SLASH.x0) * t + nx * across + cap * 0.2, SLASH.y0 + (SLASH.y1 - SLASH.y0) * t + ny * across];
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

/** A CSS colour (oklch included) as a three.js Color, read back through a canvas. */
export function cssColor(css: string): Color {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return new Color().setRGB(r / 255, g / 255, b / 255, "srgb");
}

export function createVoidScene(container: HTMLElement, opts: { count?: number } = {}): VoidScene {
  // The pane's one WebGL context (paneGl.ts): the pane's other states take it over from here.
  let revoked = false;
  const lease = borrowRenderer(container, () => { revoked = true; alive = false; handoff.active = false; pause(); ro.disconnect(); }, "boot");
  handoff.active = true;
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
    const [x, y] = markPoint(rand);
    // The camera's y points down: flip the mark so its slash runs from top right to bottom left.
    target.set([x, -y], i * 2);
    // Start anywhere in the panel (0..2 in half-viewport units), a little beyond its edges too.
    start.set([rand() * 2.2 - 0.1, rand() * 2.2 - 0.1, rand()], i * 3);
    // Thresholds: a few points form the mark early, most of it while the kernel boots.
    seed.set([Math.pow(rand(), 0.85) * 0.92 + 0.04, rand() * 6.283, 0.08 + rand() * 0.22, rand()], i * 4);
    tint[i] = rand() < 0.05 ? 1 : 0;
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
    handoff.mark = [x, y, r];
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0, last = performance.now(), acc = 0, alive = true;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    // At most ~60 fps on fast displays.
    acc += dt; last = now;
    if (acc < 1 / 62) return;
    const step = acc; acc = 0;
    if (!w || !h) return;
    uniforms.uTime.value += step;
    uniforms.uProgress.value += (goal - uniforms.uProgress.value) * (1 - Math.exp(-step * 4));
    handoff.progress = uniforms.uProgress.value;
    uniforms.uOpacity.value += (1 - uniforms.uOpacity.value) * (1 - Math.exp(-step * 2.5));
    renderer.render(scene, camera);
  };
  const run = () => { if (alive && !raf && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.visibilityState === "visible" ? run() : pause());
  document.addEventListener("visibilitychange", onVis);
  run();

  return {
    setProgress(p) { goal = Math.max(goal, Math.min(1, p)); },
    setAnchor(x, y, r) { anchor = [x, y, r]; place(); },
    setColors(fg, accent, dark) {
      uniforms.uColor.value.copy(cssColor(fg));
      uniforms.uAccent.value.copy(cssColor(accent));
      // On dark, overlapping points add up to light; on light, they layer as ink.
      material.blending = dark ? AdditiveBlending : NormalBlending;
      material.needsUpdate = true;
    },
    dispose() {
      alive = false;
      if (!revoked) handoff.active = false;
      pause();
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      geometry.dispose();
      material.dispose();
      lease.release();
    },
  };
}
