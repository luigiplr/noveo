// The Deploy dialog's band: points in the boot scene's language (voidField.ts) that form
// the chosen provider's mark, stream up and away while a deploy runs, settle into a check
// when it's live, and scatter red when it fails. For a provider that refuses browser tabs
// ("bridge"), three marks (this tab, your computer, the provider) with a stream that goes
// through the computer, and a direct one that breaks up at the wall, 3 the wall halfway. For an unofficial sign-in's
// notice ("signin"), you, Noveo acting for you (as the CLI whose sign-in it uses) and
// the provider, with the stream running through Noveo. The marks come from ./trio.ts. One THREE.Points draw;
// motion is in the vertex shader. Loaded on first open (it pulls in three) and disposed on close.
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
import type { TrioMark } from "./trio";
import { sceneLoop } from "../sceneLoop";

export type LaunchMode = "idle" | "launch" | "done" | "error" | "bridge" | "signin";
export type LaunchScene = {
  /** The shape the points form: SVG path data in a 24×24 box, filled or stroked. */
  /** `accent`: the part drawn in the accent colour (the Noveo mark's dot). */
  setShape(path: string, opts?: { stroke?: number; evenodd?: boolean; accent?: string }): void;
  /** Bridge mode's three marks: this tab, your computer, and the provider's (SVG path data). */
  /** Bridge and sign-in modes: three marks across the band, left to right (./trio.ts). */
  setTrio(marks: TrioMark[]): void;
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
uniform float uBridge;
uniform float uBroken;
uniform vec2 uNodeL;
uniform vec2 uNodeM;
uniform vec2 uNodeR;
attribute vec2 aFrom;
attribute vec2 aTo;
attribute vec4 aSeed;   // x: order, y: phase, z: speed, w: size
attribute float aDust;  // 1: a background mote, never part of the shape
attribute float aAccent; // 1: on the mark's accent part (the Noveo mark's dot)
attribute float aRole;  // bridge mode: 0 a mark, 1 the stream through your computer, 2 the direct one that breaks up at the wall, 3 the wall
varying float vAlpha;
varying float vDust;
varying float vRole;
varying float vAccent;

vec2 bez(vec2 a, vec2 c, vec2 b, float t) { return mix(mix(a, c, t), mix(c, b, t), t); }

void main() {
  vec2 shape = mix(aFrom, aTo, smoothstep(aSeed.x * 0.45, aSeed.x * 0.45 + 0.55, uMix));
  vec2 center = uCenter - vec2(0.0, uBridge * uSize.y * 0.08);
  vec2 home = center + shape * uScale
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

  // Bridge: the stream dips from this tab into your computer and on to the provider; the
  // direct arc climbs toward the provider and breaks up at its top.
  float f = fract(aSeed.y * 0.159 + uTime * (0.16 + 0.12 * aSeed.z));
  float wob = sin(aSeed.y * 13.0 + uTime * 2.0) * 2.0;
  float seg = step(0.5, f);
  float t = fract(f * 2.0);
  vec2 dip = vec2(0.0, uSize.y * 0.16);
  vec2 relay = seg < 0.5 ? bez(uNodeL, (uNodeL + uNodeM) * 0.5 + dip, uNodeM, t) : bez(uNodeM, (uNodeM + uNodeR) * 0.5 + dip, uNodeR, t);
  relay.y += wob;
  float ends = smoothstep(0.12, 0.3, t) * (1.0 - smoothstep(0.7, 0.88, t));
  // The direct way, as the Network picture's: straight at the provider along the top, it reaches
  // the wall (the browser blocks it) and falls apart; the relay's way goes under the wall.
  float d = fract(aSeed.y * 0.159 + uTime * (0.4 + 0.3 * aSeed.z));
  float wallX = (uNodeL.x + uNodeM.x) * 0.5;
  float lane = uNodeL.y - uSize.y * 0.26;
  float stopAt = (wallX - 6.0 - uNodeL.x) / (uNodeR.x - uNodeL.x);
  float past = max(0.0, d - stopAt) / (1.0 - stopAt);
  vec2 direct = vec2(mix(uNodeL.x, uNodeR.x, min(d, stopAt)) - past * 26.0, lane + (aSeed.w - 0.5) * 6.0 + (aSeed.z - 0.5) * past * 60.0);
  // The wall: a faint red line of points, shimmering where the stream hits it.
  float isWall = step(2.5, aRole);
  float wy = lane + (aSeed.x - 0.5) * uSize.y * 0.3;
  float hit = exp(-pow((wy - lane) / 10.0, 2.0)) * (0.5 + 0.5 * sin(uTime * 9.0 + aSeed.y * 20.0));
  direct = mix(direct, vec2(wallX + (aSeed.w - 0.5) * 2.0, wy), isWall);
  float broken = step(1.5, aRole) * uBroken;
  vec2 flow = mix(relay, direct, broken);
  float flowing = uBridge * step(0.5, aRole) * (1.0 - aDust);

  vec2 pos = mix(home, plume, stream);
  pos = mix(pos, thrown, uScatter * (1.0 - aDust));
  pos = mix(pos, flow, flowing);
  pos = mix(pos, dust, aDust);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  float size = mix(1.6 + 1.2 * aSeed.w, 1.0 + 0.9 * aSeed.w, aDust);
  gl_PointSize = size * uDpr;
  float fade = 1.0 - stream * smoothstep(0.35, 1.0, k);
  float directAlpha = mix(0.7 * (1.0 - smoothstep(0.0, 0.6, past)) * smoothstep(0.0, 0.08, d), 0.3 + 0.4 * hit, isWall);
  float flowAlpha = mix(0.85 * ends, directAlpha, broken);
  vAlpha = mix(mix(0.9 * fade * (1.0 - 0.55 * uScatter), flowAlpha, flowing), 0.10 + 0.14 * aSeed.w, aDust);
  vDust = aDust;
  vRole = (step(0.5, aRole) + broken) * flowing;
  vAccent = aAccent * (1.0 - flowing) * (1.0 - aDust);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uTint;
uniform float uTintMix;
uniform float uOpacity;
uniform vec3 uAccent;
uniform vec3 uBad;
varying float vAlpha;
varying float vDust;
varying float vRole;
varying float vAccent;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float alpha = (1.0 - smoothstep(0.12, 0.5, d)) * vAlpha * uOpacity; // edges in order: reversed ones are undefined in GLSL
  vec3 col = mix(uColor, uTint, uTintMix * (1.0 - vDust));
  col = mix(col, uAccent, max(clamp(vRole, 0.0, 1.0), vAccent));
  col = mix(col, uBad, clamp(vRole - 1.0, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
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

/**
 * `n` points inside (or along) an SVG path, centred, in units where the 24-box spans -1..1, and
 * which of them fall on `opts.accent` (a part of the path, like the Noveo mark's dot).
 */
function sample(path: string, n: number, rand: () => number, opts: { stroke?: number; evenodd?: boolean; accent?: string }): { pts: Float32Array; accent: Uint8Array } {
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
  const accent = new Uint8Array(n);
  const part = opts.accent ? new Path2D(opts.accent) : null;
  if (part) g.lineWidth = 1.2; // a little past the part's edge, where the fill's anti-aliasing lands
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, half = R / 2;
  for (let i = 0; i < n; i++) {
    const j = Math.floor(rand() * (hits.length / 2)) * 2;
    const hx = hits[j]!, hy = hits[j + 1]!;
    out[i * 2] = (hx - cx + rand() - 0.5) / half;
    out[i * 2 + 1] = (hy - cy + rand() - 0.5) / half;
    if (part && (g.isPointInPath(part, hx + 0.5, hy + 0.5) || g.isPointInStroke(part, hx + 0.5, hy + 0.5))) accent[i] = 1;
  }
  return { pts: out, accent };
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
  const role = new Float32Array(count);
  /** Bridge mode: which mark a point forms (0 tab, 1 computer, 2 provider), when it isn't in a stream. */
  const node = new Uint8Array(count);

  for (let i = 0; i < count; i++) {
    seed.set([rand(), rand() * 6.2832, rand(), rand()], i * 4);
    dust[i] = rand() < 0.16 ? 1 : 0;
    const r = rand();
    role[i] = r < 0.17 ? 1 : r < 0.25 ? 2 : r < 0.29 ? 3 : 0;
    const n = rand();
    node[i] = n < 0.27 ? 0 : n < 0.57 ? 1 : 2;
  }
  const geometry = new BufferGeometry();
  const aFrom = new BufferAttribute(from, 2);
  const aTo = new BufferAttribute(to, 2);
  geometry.setAttribute("aFrom", aFrom);
  geometry.setAttribute("aTo", aTo);
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aDust", new BufferAttribute(dust, 1));
  geometry.setAttribute("aRole", new BufferAttribute(role, 1));
  const accentOf = new Float32Array(count);
  const aAccent = new BufferAttribute(accentOf, 1);
  geometry.setAttribute("aAccent", aAccent);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.boundingSphere = null;

  const uniforms = {
    uTime: { value: 0 }, uMix: { value: 1 }, uLaunch: { value: 0 }, uScatter: { value: 0 }, uDpr: { value: 1 },
    uCenter: { value: [0, 0] as [number, number] }, uScale: { value: 40 }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: new Color(0x222222) }, uTint: { value: new Color(0x3b6ff5) }, uTintMix: { value: 0 }, uOpacity: { value: opts.still ? 1 : 0 },
    uBridge: { value: 0 }, uBroken: { value: 0 }, uNodeL: { value: [0, 0] as [number, number] }, uNodeM: { value: [0, 0] as [number, number] }, uNodeR: { value: [0, 0] as [number, number] },
    uAccent: { value: new Color(0x3b6ff5) }, uBad: { value: new Color(0xe5484d) },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  // Goals the uniforms ease toward.
  let mode: LaunchMode = "idle";
  const goal = { launch: 0, scatter: 0, tint: 0, bridge: 0 };
  /** Bridge mode's marks, sampled once per provider: tab, computer, provider. */
  let bridge: { samples: { pts: Float32Array; accent: Uint8Array }[] } | null = null;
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
    // Bridge mode's marks: spread across the band (LaunchBand's labels sit under the same spots).
    const spread = Math.min(w * 0.32, 200), y = h * 0.46;
    uniforms.uNodeL.value = [w / 2 - spread, y];
    uniforms.uNodeM.value = [w / 2, y];
    uniforms.uNodeR.value = [w / 2 + spread, y];
    if (bridge) layoutBridge(false);
    if (opts.still) draw();
  };
  const draw = () => { if (w && h) renderer.render(scene, camera); };

  const frame = (dt: number) => {
    const e = (rate: number) => 1 - Math.exp(-dt * rate);
    uniforms.uTime.value += dt;
    uniforms.uMix.value += (1 - uniforms.uMix.value) * e(2.4);
    uniforms.uLaunch.value += (goal.launch - uniforms.uLaunch.value) * e(goal.launch ? 1.6 : 3);
    uniforms.uScatter.value += (goal.scatter - uniforms.uScatter.value) * e(3.2);
    uniforms.uTintMix.value += (goal.tint - uniforms.uTintMix.value) * e(3);
    uniforms.uOpacity.value += (1 - uniforms.uOpacity.value) * e(3);
    uniforms.uBridge.value += (goal.bridge - uniforms.uBridge.value) * e(2.4);
    draw();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  // The shared loop: paused off screen and in a hidden tab, and capped at 60 fps (the plume is
  // fast), so a 120 Hz screen doesn't draw it twice as often for nothing.
  const loop = sceneLoop(container, frame, { still: opts.still, fps: 60 });

  /** Still frames jump to their goals. */
  const settle = () => {
    if (!opts.still) return;
    uniforms.uMix.value = 1;
    uniforms.uLaunch.value = 0; // a still frame shows the shape, not a plume
    uniforms.uScatter.value = goal.scatter * 0.35;
    uniforms.uTintMix.value = goal.tint;
    uniforms.uBridge.value = goal.bridge;
    draw();
  };

  let shapeKey = "";

  /** Points onto the three marks, in shape units around the centre. `ease`: from where they are now. */
  const layoutBridge = (ease: boolean) => {
    if (!bridge || !w) return;
    const m = uniforms.uMix.value;
    if (ease) for (let i = 0; i < count * 2; i++) from[i] = from[i]! + (to[i]! - from[i]!) * m;
    const unit = uniforms.uScale.value, spread = Math.min(w * 0.32, 200) / unit;
    const at = [-spread, 0, spread], size = [0.5, 0.55, 0.68];
    for (let i = 0; i < count; i++) {
      const k = node[i]!, s = bridge.samples[k]!;
      to[i * 2] = at[k]! + s.pts[i * 2]! * size[k]!;
      to[i * 2 + 1] = s.pts[i * 2 + 1]! * size[k]!;
      accentOf[i] = s.accent[i]!;
    }
    aFrom.needsUpdate = aTo.needsUpdate = aAccent.needsUpdate = true;
    if (ease) uniforms.uMix.value = 0;
  };
  return {
    setShape(path, o = {}) {
      const key = `${path}|${o.stroke ?? ""}|${o.accent ?? ""}`;
      if (key === shapeKey) return;
      const first = !shapeKey;
      shapeKey = key;
      bridge = null;
      // Start from where the points are now, so a change mid-way stays continuous.
      const m = uniforms.uMix.value;
      for (let i = 0; i < count * 2; i++) from[i] = first ? 0 : from[i]! + (to[i]! - from[i]!) * m;
      const s = sample(path, count, mulberry(0x51 + path.length), o);
      to.set(s.pts);
      accentOf.set(s.accent);
      if (first) for (let i = 0; i < count * 2; i++) from[i] = to[i]! * 0.15; // the first shape grows out of its centre
      aFrom.needsUpdate = aTo.needsUpdate = aAccent.needsUpdate = true;
      uniforms.uMix.value = 0;
      settle();
    },
    setTrio(marks) {
      const key = JSON.stringify(marks);
      if (key === shapeKey) return;
      const first = !shapeKey;
      shapeKey = key;
      const r = mulberry(0x77 + key.length);
      bridge = { samples: marks.map((m) => sample(m.path, count, r, { stroke: m.stroke, evenodd: m.evenodd, accent: m.accent })) };
      if (first) from.fill(0);
      layoutBridge(true);
      settle();
    },
    setMode(next) {
      mode = next;
      goal.launch = mode === "launch" ? 1 : 0;
      goal.scatter = mode === "error" ? 1 : 0;
      goal.tint = mode === "idle" || mode === "bridge" || mode === "signin" ? 0 : 1;
      goal.bridge = mode === "bridge" || mode === "signin" ? 1 : 0;
      uniforms.uBroken.value = mode === "bridge" ? 1 : 0;
      uniforms.uTint.value.copy(mode === "done" ? tints.ok : mode === "error" ? tints.bad : tints.accent);
      settle();
    },
    setColors(c) {
      const x = !c.dark;
      uniforms.uColor.value.copy(cssColor(c.fg, x));
      tints.accent.copy(cssColor(c.accent, x));
      tints.ok.copy(cssColor(c.ok, x));
      tints.bad.copy(cssColor(c.bad, x));
      uniforms.uAccent.value.copy(tints.accent);
      uniforms.uBad.value.copy(tints.bad);
      uniforms.uTint.value.copy(mode === "done" ? tints.ok : mode === "error" ? tints.bad : tints.accent);
      material.blending = c.dark ? AdditiveBlending : NormalBlending;
      material.needsUpdate = true;
      draw();
    },
    dispose() {
      loop.dispose();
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
