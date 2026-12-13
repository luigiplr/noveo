// The Chat's quiet point scenes, in the preview's particle language (voidField.ts) but far
// calmer: few points, low opacity, barely moving. "restore": faint message shapes where the
// restored conversation will land. "empty": the mark breathing over a sparse field.
// One WebGL context of its own (the preview pane keeps its own one), made on demand and let
// go on dispose(). Imported only when a scene shows: it pulls in three.
import { BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, markPoint, mulberry } from "../voidField";

export type ChatFieldMode = "restore" | "empty";
export type ChatField = { fadeOut(ms: number): void; setColors(fg: string, accent: string, dark: boolean): void; dispose(): void };

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uBreath;
uniform vec2 uMark;
uniform float uLight;   // 1 on the light theme: a solid mark in ink, no stray field
attribute vec2 aPos;    // CSS pixels, y down
attribute vec3 aSeed;   // x: phase, y: size, z: alpha
attribute vec3 aKind;   // x: 1 on the mark (it breathes about uMark), y: 1 on its dot, z: 1 in the field around it
varying float vAlpha;
varying float vTint;
void main() {
  vec2 p = aPos;
  p = mix(p, uMark + (p - uMark) * uBreath, aKind.x);
  // A slow wander of a pixel or two: alive, never busy. Less on light, where ink shows every tremor.
  p += vec2(sin(uTime * 0.25 + aSeed.x), cos(uTime * 0.21 + aSeed.x * 1.7)) * mix(1.4, 0.5, uLight);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  // On light the mark's points grow and firm up until they join into one stroke; the field is not drawn.
  float onMark = aKind.x * uLight;
  gl_PointSize = aSeed.y * mix(1.0, 1.3, onMark) * uDpr;
  vAlpha = mix(aSeed.z, 0.8, onMark) * (1.0 - aKind.z * uLight);
  vTint = aKind.y * uLight;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform float uOpacity;
uniform float uLight;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(uColor, uAccent, vTint), (1.0 - smoothstep(mix(0.1, 0.2, uLight), 0.5, d)) * vAlpha * uOpacity);
}`;

type Shape = { x: number; y: number; w: number; h: number; r: number };

/** Faint message shapes, bottom up from the composer: a reply's lines, a user bubble, more lines. */
function restoreShapes(w: number, h: number): Shape[] {
  const pad = Math.max(20, Math.min(40, w * 0.05));
  const col = Math.min(w - pad * 2, 704);
  const left = (w - col) / 2;
  const line = (y: number, f: number): Shape => ({ x: left, y, w: col * f, h: 9, r: 4 });
  let y = h - 150;
  const out: Shape[] = [];
  for (const f of [0.55, 0.85, 0.92]) { out.push(line(y, f)); y -= 26; }
  y -= 22;
  out.push({ x: left + col * 0.45, y: y - 30, w: col * 0.55, h: 40, r: 16 });
  y -= 86;
  for (const f of [0.7, 0.95]) { out.push(line(y, f)); y -= 26; }
  return out.filter((s) => s.y > 20);
}

function inShape(s: Shape, rand: () => number): [number, number] {
  for (;;) {
    const x = s.x + rand() * s.w, y = s.y + rand() * s.h;
    const cx = Math.max(s.x + s.r, Math.min(s.x + s.w - s.r, x)), cy = Math.max(s.y + s.r, Math.min(s.y + s.h - s.r, y));
    if (Math.hypot(x - cx, y - cy) <= s.r) return [x, y];
  }
}

export function createChatField(container: HTMLElement, mode: ChatFieldMode, opts: { still: boolean; mark?: [number, number, number] }): ChatField {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  container.appendChild(canvas);
  const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  const camera = new OrthographicCamera(0, w, 0, h, -10, 10);

  const rand = mulberry(mode === "restore" ? 0x5eed : 0x0f0f);
  const pos: number[] = [], seed: number[] = [], kind: number[] = [];
  const add = (x: number, y: number, size: number, alpha: number, m = 0, dot = 0, field = 0) => { pos.push(x, y); seed.push(rand() * 6.283, size, alpha); kind.push(m, dot, field); };
  const [mx, my, mr] = opts.mark ?? [w / 2, h * 0.4, 26];
  if (mode === "restore") {
    // About one point per 34 px² of shape; each soft-edged, so the shapes read at ~0.3 opacity.
    for (const s of restoreShapes(w, h)) {
      const n = Math.round((s.w * s.h) / 34);
      for (let i = 0; i < n; i++) { const [x, y] = inShape(s, rand); add(x, y, 1.8 + rand() * 0.9, 0.45 + rand() * 0.25); }
    }
  } else {
    for (let i = 0; i < 260; i++) { const [x, y, dot] = markPoint(rand); add(mx + x * mr, my - y * mr, 1.2 + rand() * 0.7, 0.5 + rand() * 0.3, 1, dot ? 1 : 0); }
    // A sparse, still field around it.
    const field = Math.round((w * h) / 9000);
    for (let i = 0; i < field; i++) add(rand() * w, rand() * h, 0.9 + rand() * 0.6, 0.12 + rand() * 0.12, 0, 0, 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("aPos", new BufferAttribute(new Float32Array(pos), 2));
  geometry.setAttribute("aSeed", new BufferAttribute(new Float32Array(seed), 3));
  geometry.setAttribute("aKind", new BufferAttribute(new Float32Array(kind), 3));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(kind.length), 3));
  const uniforms = {
    uTime: { value: 0 }, uDpr: { value: dpr }, uBreath: { value: 1 }, uMark: { value: [mx, my] as [number, number] },
    uColor: { value: cssColor("#888") }, uAccent: { value: cssColor("#888") }, uOpacity: { value: opts.still ? 1 : 0 }, uLight: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let goal = 1, fadeRate = 2.5, raf = 0, last = performance.now(), visible = true, alive = true;
  const draw = () => renderer.render(scene, camera);
  const frame = (now: number) => {
    raf = 0;
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    uniforms.uTime.value += dt;
    // The mark breathes on a ~6 s cycle, by under 2 %.
    uniforms.uBreath.value = 1 + 0.018 * Math.sin((uniforms.uTime.value / 6) * Math.PI * 2);
    uniforms.uOpacity.value += (goal - uniforms.uOpacity.value) * (1 - Math.exp(-dt * fadeRate));
    draw();
    // About 30 fps is plenty for this much motion.
    if (visible && document.visibilityState === "visible") raf = window.setTimeout(() => requestAnimationFrame(frame), 33) as unknown as number;
  };
  const run = () => { if (!raf && alive && !opts.still) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const onVis = () => run();
  document.addEventListener("visibilitychange", onVis);
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) run(); });
  io.observe(container);
  if (opts.still) requestAnimationFrame(draw);
  else run();

  return {
    fadeOut(ms) {
      goal = 0;
      fadeRate = 4000 / Math.max(50, ms);
      if (opts.still) { uniforms.uOpacity.value = 0; draw(); }
    },
    setColors(fg, accent, dark) {
      uniforms.uColor.value.copy(cssColor(fg, !dark));
      uniforms.uAccent.value.copy(cssColor(accent, !dark));
      uniforms.uLight.value = dark ? 0 : 1;
      if (opts.still || !raf) draw();
    },
    dispose() {
      alive = false;
      clearTimeout(raf);
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      io.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
