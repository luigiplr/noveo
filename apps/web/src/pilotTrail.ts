// A faint trail behind the agent's cursor (pilot.ts): points in the agent's colour peel off the
// tip as it moves and fade within a second, and a click throws a small ring of them. One
// THREE.Points, motion in the vertex shader. It loads with the cursor's first move, draws only
// while points are alive, and lets its WebGL context go after a few idle seconds, so a resting
// cursor costs nothing. The cursor only shows while the pane's own scene is off (PreviewPane's
// allowPilot), so the pane never holds two contexts. Reduced motion and no WebGL: no trail.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";

export type PilotTrail = {
  /** The cursor's tip moved to (x, y), pane px. */
  move(x: number, y: number): void;
  /** A click at (x, y). */
  burst(x: number, y: number): void;
  dispose(): void;
};

const N = 160;
/** Seconds without a live point before the renderer is let go. */
const IDLE_DISPOSE = 4;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
attribute vec2 aOrigin;
attribute vec2 aVel;
attribute vec3 aLife; // birth, life, size
varying float vK;
void main() {
  float age = uTime - aLife.x;
  float k = clamp(age / aLife.y, 0.0, 1.0);
  // Eased drift: fast off the tip, settling, with a slight sink.
  vec2 pos = aOrigin + aVel * (1.0 - exp(-age * 3.2)) / 3.2 + vec2(0.0, 6.0 * age * age);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  gl_PointSize = (age < 0.0 || k >= 1.0) ? 0.0 : mix(aLife.z, aLife.z * 0.35, k) * uDpr;
  vK = (age < 0.0) ? 1.0 : k;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uGlow; // how white a new point starts: light on dark, none on a light page
varying float vK;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5 || vK >= 1.0) discard;
  float a = (1.0 - smoothstep(0.1, 0.5, d)) * (1.0 - vK) * (1.0 - vK) * uAlpha;
  gl_FragColor = vec4(mix(uColor, mix(vec3(1.0), uColor, 0.35 + 0.65 * vK), uGlow), a);
}`;

type Uniforms = { uTime: { value: number }; uDpr: { value: number }; uColor: { value: Color }; uAlpha: { value: number }; uGlow: { value: number } };

const reduced = (w: Window) => w.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** null when the trail shouldn't run (reduced motion, no WebGL). */
export function createPilotTrail(pane: HTMLElement): PilotTrail | null {
  const win = pane.ownerDocument.defaultView ?? window;
  if (reduced(win)) return null;

  const origin = new Float32Array(N * 2), vel = new Float32Array(N * 2), life = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) life.set([-1e3, 1, 0], i * 3); // all spent
  let next = 0, lastX = NaN, lastY = NaN, latest = -1e3, carry = 0;
  const clock = () => performance.now() / 1000;

  let gl: { renderer: WebGLRenderer; scene: Scene; camera: OrthographicCamera; points: Points; mat: ShaderMaterial; u: Uniforms; geo: BufferGeometry; attrs: BufferAttribute[]; ro: ResizeObserver } | null = null;
  let raf = 0, idleSince = 0, failed = false, dirty = true;
  /** The colour and theme last applied, so a kick that changes neither skips the canvas read. */
  let shownCss = "", shownDark: boolean | null = null;

  function build() {
    if (gl || failed) return gl;
    try {
      const canvas = pane.ownerDocument.createElement("canvas");
      canvas.className = "pilot-trail";
      const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power", premultipliedAlpha: false });
      renderer.setClearColor(0x000000, 0);
      pane.append(canvas);
      const camera = new OrthographicCamera(0, 1, 0, 1, -1, 1);
      const geo = new BufferGeometry();
      const attrs = [new BufferAttribute(origin, 2), new BufferAttribute(vel, 2), new BufferAttribute(life, 3)];
      const [aOrigin, aVel, aLife] = attrs as [BufferAttribute, BufferAttribute, BufferAttribute];
      geo.setAttribute("aOrigin", aOrigin);
      geo.setAttribute("aVel", aVel);
      geo.setAttribute("aLife", aLife);
      geo.setAttribute("position", new BufferAttribute(new Float32Array(N * 3), 3));
      geo.boundingSphere = null;
      // Kept typed beside the material, which holds this same object.
      const u: Uniforms = { uTime: { value: 0 }, uDpr: { value: 1 }, uColor: { value: new Color() }, uAlpha: { value: 0.5 }, uGlow: { value: 0 } };
      const mat = new ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false,
        uniforms: u,
      });
      const points = new Points(geo, mat);
      points.frustumCulled = false;
      const scene = new Scene();
      scene.add(points);
      const ro = new ResizeObserver(() => size());
      ro.observe(pane);
      gl = { renderer, scene, camera, points, mat, u, geo, attrs, ro };
      dirty = true; shownCss = ""; shownDark = null;
      size();
      colors();
      return gl;
    } catch {
      failed = true; // no WebGL: the cursor stays as it is
      return null;
    }
  }

  function size() {
    if (!gl) return;
    const w = pane.clientWidth, h = pane.clientHeight, dpr = Math.min(win.devicePixelRatio || 1, 2);
    gl.renderer.setPixelRatio(dpr);
    gl.renderer.setSize(w, h, false);
    gl.camera.right = w; gl.camera.bottom = h;
    gl.camera.updateProjectionMatrix();
    gl.u.uDpr.value = dpr;
  }

  /** The agent's colour, and how it blends: added light on dark, plain over light. */
  function colors() {
    if (!gl) return;
    const css = getComputedStyle(pane).getPropertyValue("--agent").trim() || "#3b6ff5";
    const dark = pane.ownerDocument.documentElement.classList.contains("dark");
    if (css === shownCss && dark === shownDark) return;
    shownCss = css; shownDark = dark;
    const c = pane.ownerDocument.createElement("canvas").getContext("2d");
    if (c) {
      c.fillStyle = css;
      c.fillRect(0, 0, 1, 1);
      const [r, g, b] = c.getImageData(0, 0, 1, 1).data; // one pixel: four bytes
      gl.u.uColor.value.setRGB(r! / 255, g! / 255, b! / 255, "srgb");
    }
    gl.mat.blending = dark ? AdditiveBlending : NormalBlending;
    gl.u.uAlpha.value = dark ? 0.3 : 0.25;
    gl.u.uGlow.value = dark ? 1 : 0;
    gl.mat.needsUpdate = true;
  }

  function emit(x: number, y: number, vx: number, vy: number, lifeS: number, px: number) {
    const i = next;
    next = (next + 1) % N;
    origin.set([x, y], i * 2);
    vel.set([vx, vy], i * 2);
    const t = clock();
    life.set([t, lifeS, px], i * 3);
    latest = Math.max(latest, t + lifeS);
    dirty = true;
  }

  function frame() {
    raf = 0;
    if (!gl) return;
    const t = clock();
    gl.u.uTime.value = t;
    // Uploaded only after a point was emitted: the motion itself is in the shader.
    if (dirty) { for (const a of gl.attrs) a.needsUpdate = true; dirty = false; }
    gl.renderer.render(gl.scene, gl.camera);
    if (t < latest + 0.05) { raf = win.requestAnimationFrame(frame); return; }
    // Nothing alive: clear once, then let the context go if it stays quiet.
    gl.renderer.clear();
    idleSince = t;
    win.setTimeout(() => { if (!raf && clock() - idleSince >= IDLE_DISPOSE - 0.05) release(); }, IDLE_DISPOSE * 1000);
  }
  const kick = () => {
    if (!build() || raf || pane.ownerDocument.visibilityState === "hidden") return;
    colors();
    raf = win.requestAnimationFrame(frame);
  };

  function release() {
    if (!gl) return;
    win.cancelAnimationFrame(raf);
    raf = 0;
    gl.ro.disconnect();
    gl.geo.dispose();
    gl.mat.dispose();
    gl.renderer.dispose();
    gl.renderer.forceContextLoss();
    gl.renderer.domElement.remove();
    gl = null;
  }

  return {
    move(x, y) {
      if (Number.isNaN(lastX)) { lastX = x; lastY = y; return; }
      const dx = x - lastX, dy = y - lastY, d = Math.hypot(dx, dy);
      lastX = x; lastY = y;
      if (d < 0.5) return;
      // About one point per 16 px travelled, along the segment, drifting back against the motion.
      carry += d / 16;
      const n = Math.min(2, Math.floor(carry));
      carry -= n;
      for (let k = 0; k < n; k++) {
        const f = (k + Math.random()) / Math.max(1, n);
        const j = () => (Math.random() - 0.5) * 10;
        emit(x - dx * f, y - dy * f, (-dx / d) * 8 + j(), (-dy / d) * 8 + j(), 0.4 + Math.random() * 0.3, 1.6 + Math.random() * 0.9);
      }
      if (n) kick();
    },
    burst(x, y) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.random() * 0.5, s = 16 + Math.random() * 12;
        emit(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.35 + Math.random() * 0.15, 1.4 + Math.random() * 0.6);
      }
      kick();
    },
    dispose: release,
  };
}
