// The Deploy dialog's band: points in the boot scene's language (voidField.ts) that form
// the chosen provider's mark, stream up and away while a deploy runs, settle into a check
// when it's live, and scatter red when it fails. One THREE.Points draw; motion is in the
// vertex shader. Loaded on first open (it pulls in three) and disposed on close.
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
  WebGLRenderer,
} from "three";

export type LaunchMode = "idle" | "launch" | "done" | "error";
export type LaunchScene = {
  /** The shape the points form: SVG path data in a 24×24 box, filled or stroked. */
  setShape(path: string, opts?: { stroke?: number; evenodd?: boolean }): void;
  setMode(mode: LaunchMode): void;
  setColors(c: { fg: string; accent: string; ok: string; bad: string; dark: boolean }): void;
  dispose(): void;
};

const VERT = /* glsl */ `
uniform float uTime;
uniform float uMix;
uniform float uLaunch;
uniform float uScatter;
uniform float uDpr;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uSize;
attribute vec2 aFrom;
attribute vec2 aTo;
attribute vec4 aSeed;   // x: order, y: phase, z: speed, w: size
attribute float aDust;  // 1: a background mote, never part of the shape
varying float vAlpha;
varying float vDust;

void main() {
  vec2 shape = mix(aFrom, aTo, smoothstep(aSeed.x * 0.45, aSeed.x * 0.45 + 0.55, uMix));
  vec2 home = uCenter + shape * uScale
    + vec2(sin(uTime * 1.2 + aSeed.y * 7.0), cos(uTime * 1.05 + aSeed.y * 5.0)) * 0.7;

  // Motes drift slowly across the band.
  vec2 dust = vec2(fract(aSeed.x + uTime * 0.006 * aSeed.z) * uSize.x, aSeed.y / 6.2832 * uSize.y)
    + vec2(0.0, sin(uTime * 0.4 * aSeed.z + aSeed.y) * 6.0);

  // Launch: the mark lifts a little and hums; points peel off it and rush upward, faster
  // as they go, thinning into streaks that leave the band, and keep coming.
  home.y -= uLaunch * (6.0 + 2.0 * sin(uTime * 9.0 + aSeed.y));
  float stream = step(aSeed.x, 0.42) * uLaunch;
  float k = fract(aSeed.y * 0.159 + uTime * (0.45 + 0.7 * aSeed.z));
  float lift = k * k * k * (uCenter.y + uScale * 2.0);
  vec2 plume = home + vec2((home.x - uCenter.x) * -0.35 * k + sin(aSeed.y * 9.0) * 4.0 * k, -lift);

  // Failure: thrown outward, slowing.
  float ang = aSeed.y;
  vec2 thrown = home + vec2(cos(ang), sin(ang)) * uScatter * (30.0 + 90.0 * aSeed.z) + vec2(0.0, uScatter * uScatter * 18.0);

  vec2 pos = mix(home, plume, stream);
  pos = mix(pos, thrown, uScatter * (1.0 - aDust));
  pos = mix(pos, dust, aDust);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  float size = mix(1.6 + 1.2 * aSeed.w, 1.0 + 0.9 * aSeed.w, aDust);
  gl_PointSize = size * uDpr;
  float fade = 1.0 - stream * smoothstep(0.35, 1.0, k);
  vAlpha = mix(0.9 * fade * (1.0 - 0.55 * uScatter), 0.10 + 0.14 * aSeed.w, aDust);
  vDust = aDust;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uTint;
uniform float uTintMix;
uniform float uOpacity;
varying float vAlpha;
varying float vDust;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float alpha = (1.0 - smoothstep(0.12, 0.5, d)) * vAlpha * uOpacity; // edges in order: reversed ones are undefined in GLSL
  gl_FragColor = vec4(mix(uColor, uTint, uTintMix * (1.0 - vDust)), alpha);
}`;

/**
 * A CSS colour as a three.js Color. `exact` keeps its sRGB values as they are: this raw shader
 * writes colours to the canvas unconverted, so on light that shows the token as CSS does
 * (converting to linear made ink near black and the accent navy). Dark keeps the conversion its glow was tuned with.
 */
function cssColor(css: string, exact = false): Color {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const px = c.getImageData(0, 0, 1, 1).data;
  const r = px[0]!, g = px[1]!, b = px[2]!;
  return exact ? new Color(r / 255, g / 255, b / 255) : new Color().setRGB(r / 255, g / 255, b / 255, "srgb");
}

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` points inside (or along) an SVG path, centred, in units where the 24-box spans -1..1. */
function sample(path: string, n: number, rand: () => number, opts: { stroke?: number; evenodd?: boolean }): Float32Array {
  const R = 160;
  const cv = document.createElement("canvas");
  cv.width = cv.height = R;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.scale(R / 24, R / 24);
  const p = new Path2D(path);
  if (opts.stroke) {
    g.lineWidth = opts.stroke;
    g.lineCap = g.lineJoin = "round";
    g.stroke(p);
  } else {
    g.fill(p, opts.evenodd ? "evenodd" : "nonzero");
  }
  const data = g.getImageData(0, 0, R, R).data;
  const hits: number[] = [];
  let minX = R, maxX = 0, minY = R, maxY = 0;
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    if (data[(y * R + x) * 4 + 3]! > 128) {
      hits.push(x, y);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  const out = new Float32Array(n * 2);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, half = R / 2;
  for (let i = 0; i < n; i++) {
    const j = Math.floor(rand() * (hits.length / 2)) * 2;
    out[i * 2] = (hits[j]! - cx + rand() - 0.5) / half;
    out[i * 2 + 1] = (hits[j + 1]! - cy + rand() - 0.5) / half;
  }
  return out;
}

export function createLaunchScene(container: HTMLElement, opts: { still?: boolean; onLost?: () => void } = {}): LaunchScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  container.appendChild(renderer.domElement);
  const onLost = (e: Event) => { e.preventDefault(); opts.onLost?.(); };
  renderer.domElement.addEventListener("webglcontextlost", onLost);
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const count = 2200;
  const rand = mulberry(0xd3);
  const from = new Float32Array(count * 2);
  const to = new Float32Array(count * 2);
  const seed = new Float32Array(count * 4);
  const dust = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seed.set([rand(), rand() * 6.2832, rand(), rand()], i * 4);
    dust[i] = rand() < 0.16 ? 1 : 0;
  }
  const geometry = new BufferGeometry();
  const aFrom = new BufferAttribute(from, 2);
  const aTo = new BufferAttribute(to, 2);
  geometry.setAttribute("aFrom", aFrom);
  geometry.setAttribute("aTo", aTo);
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aDust", new BufferAttribute(dust, 1));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.boundingSphere = null;

  const uniforms = {
    uTime: { value: 0 }, uMix: { value: 1 }, uLaunch: { value: 0 }, uScatter: { value: 0 }, uDpr: { value: 1 },
    uCenter: { value: [0, 0] as [number, number] }, uScale: { value: 40 }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: new Color(0x222222) }, uTint: { value: new Color(0x3b6ff5) }, uTintMix: { value: 0 }, uOpacity: { value: opts.still ? 1 : 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  // Goals the uniforms ease toward.
  let mode: LaunchMode = "idle";
  const goal = { launch: 0, scatter: 0, tint: 0 };
  const tints = { accent: new Color(), ok: new Color(), bad: new Color() };
  let w = 0, h = 0;
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uDpr.value = dpr;
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uSize.value = [w, h];
    uniforms.uCenter.value = [w / 2, h * 0.54];
    uniforms.uScale.value = Math.min(h * 0.32, 52);
    if (opts.still) draw();
  };
  const draw = () => { if (w && h) renderer.render(scene, camera); };

  let raf = 0, last = performance.now(), alive = true;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const e = (rate: number) => 1 - Math.exp(-dt * rate);
    uniforms.uTime.value += dt;
    uniforms.uMix.value += (1 - uniforms.uMix.value) * e(2.4);
    uniforms.uLaunch.value += (goal.launch - uniforms.uLaunch.value) * e(goal.launch ? 1.6 : 3);
    uniforms.uScatter.value += (goal.scatter - uniforms.uScatter.value) * e(3.2);
    uniforms.uTintMix.value += (goal.tint - uniforms.uTintMix.value) * e(3);
    uniforms.uOpacity.value += (1 - uniforms.uOpacity.value) * e(3);
    draw();
  };
  const run = () => { if (alive && !raf && !opts.still && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.visibilityState === "visible" ? run() : pause());
  document.addEventListener("visibilitychange", onVis);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  run();

  /** Still frames jump to their goals. */
  const settle = () => {
    if (!opts.still) return;
    uniforms.uMix.value = 1;
    uniforms.uLaunch.value = 0; // a still frame shows the shape, not a plume
    uniforms.uScatter.value = goal.scatter * 0.35;
    uniforms.uTintMix.value = goal.tint;
    draw();
  };

  let shapeKey = "";
  return {
    setShape(path, o = {}) {
      const key = `${path}|${o.stroke ?? ""}`;
      if (key === shapeKey) return;
      const first = !shapeKey;
      shapeKey = key;
      // Start from where the points are now, so a change mid-way stays continuous.
      const m = uniforms.uMix.value;
      for (let i = 0; i < count * 2; i++) from[i] = first ? 0 : from[i]! + (to[i]! - from[i]!) * m;
      to.set(sample(path, count, mulberry(0x51 + path.length), o));
      if (first) for (let i = 0; i < count * 2; i++) from[i] = to[i]! * 0.15; // the first shape grows out of its centre
      aFrom.needsUpdate = aTo.needsUpdate = true;
      uniforms.uMix.value = 0;
      settle();
    },
    setMode(next) {
      mode = next;
      goal.launch = mode === "launch" ? 1 : 0;
      goal.scatter = mode === "error" ? 1 : 0;
      goal.tint = mode === "idle" ? 0 : 1;
      uniforms.uTint.value.copy(mode === "done" ? tints.ok : mode === "error" ? tints.bad : tints.accent);
      settle();
    },
    setColors(c) {
      const x = !c.dark;
      uniforms.uColor.value.copy(cssColor(c.fg, x));
      tints.accent.copy(cssColor(c.accent, x));
      tints.ok.copy(cssColor(c.ok, x));
      tints.bad.copy(cssColor(c.bad, x));
      uniforms.uTint.value.copy(mode === "done" ? tints.ok : mode === "error" ? tints.bad : tints.accent);
      material.blending = c.dark ? AdditiveBlending : NormalBlending;
      material.needsUpdate = true;
      draw();
    },
    dispose() {
      alive = false;
      pause();
      document.removeEventListener("visibilitychange", onVis);
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      ro.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
