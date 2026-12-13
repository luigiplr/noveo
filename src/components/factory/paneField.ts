// The preview pane's states after boot, in the boot scene's points (voidField.ts):
//   empty    the ∅'s points drift loose in a calm field that breathes and leans toward the pointer.
//   working  the points build a wireframe page (paneSkeleton.ts) top to bottom, hold it,
//            let it go and build the next one; points glow agent blue as they land.
//   failed   a faint red scatter, still: nothing moves behind an error.
// One THREE.Points draw call on the pane's one renderer (paneGl.ts). Every state's layout
// is computed in the vertex shader from per-point attributes, and the states blend by
// weight, so a change of state is a morph of the points' targets, never a new scene.
// Imported only when one of these states shows (it pulls in three).
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, Timer } from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { watchLayout } from "@/ui/popout";
import { borrowRenderer } from "./paneGl";
import { handoff } from "./paneHandoff";
import { PAGES } from "./paneSkeleton";
import { cssColor, markPoint } from "./voidField";

export type PaneMode = "empty" | "working" | "failed";

export type PaneField = {
  /** The state to morph to; null fades the points out (the caller disposes after). */
  setMode(mode: PaneMode | null): void;
  /** Where the empty state's mark sits: centre and ring radius, CSS pixels in the container. */
  setMark(x: number, y: number, r: number): void;
  /** The working state's page: its top left and width, CSS pixels (height is width × ASPECT). */
  setBox(x: number, y: number, w: number): void;
  setColors(fg: string, accent: string, danger: string, dark: boolean): void;
  /** False while the pane is out of sight (another tab, another pane fullscreen): no frames. */
  setVisible(visible: boolean): void;
  dispose(): void;
};

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uHalf;
uniform vec3 uW;          // weights: empty, working, failed
uniform vec2 uCenter;     // the mark
uniform float uRadius;
uniform vec3 uBox;        // the page: x, y, width
uniform float uCycle;     // where the build is, 0..1
uniform float uVariant;   // which page: 0 or 1
uniform vec2 uPointer;
uniform float uPointerOn;
uniform float uGather;    // 1: still as the boot scene left the points (handover), 0: the empty state
uniform float uBootP;     // how far the boot's mark has formed
uniform vec3 uFrom;       // the boot's mark: x, y, radius
attribute vec3 aStart;    // drifting home, half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: phase, y: drift speed, z: size, w: arc side
attribute vec4 aMark;     // xy: a point of the mark (ring radius 1), z: on the mark (0/1), w: accent
attribute vec4 aPageA;    // xy: a point of page A (box units), z: when it lands (-1: not on the page), w: accent
attribute vec4 aPageB;
varying float vAlpha;
varying float vTint;
varying float vDanger;

const float PI = 3.14159265;

vec2 wander(float t, float ph) {
  return vec2(sin(t + ph) + 0.5 * sin(1.7 * t + 2.0 * ph), cos(0.8 * t + 1.3 * ph) + 0.5 * cos(1.3 * t + ph));
}

void main() {
  float depth = 0.45 + 0.55 * aStart.z;
  float t = uTime * aSeed.y;
  vec2 home = aStart.xy * uHalf;
  vec2 drift = home + wander(t, aSeed.x) * 18.0 * depth;
  float sum = max(uW.x + uW.y + uW.z, 1e-4);

  // Empty: the mark, loose and breathing, in a field that leans toward the pointer.
  float breath = 1.0 + 0.045 * sin(uTime * 0.55);
  float ang = uTime * 0.025;
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 center = uCenter + (uPointer - uCenter) * 0.035 * uPointerOn;
  vec2 onMark = center + rot * aMark.xy * uRadius * breath + wander(t * 1.4, aSeed.x * 3.0) * uRadius * 0.11;
  vec2 posE = mix(drift, onMark, aMark.z);
  vec2 toP = uPointer - posE;
  posE += toP * 0.14 * depth * uPointerOn * exp(-dot(toP, toP) / (2.0 * 230.0 * 230.0));
  float alphaE = mix(0.1 + 0.26 * depth, 0.42 + 0.4 * depth, aMark.z);
  float sizeE = mix(0.9 + 1.3 * aSeed.z, 1.5 + 1.0 * aSeed.z, aMark.z);
  // Handed over from the boot scene: every point on its mark as far as it had formed (as
  // voidField.ts draws it), the rest completing, then the whole mark breathes out into this.
  float th = pow(fract(aSeed.x * 0.159 + aSeed.z * 0.731), 0.85) * 0.92 + 0.04;
  float cnd = smoothstep(th - 0.16, th + 0.02, uBootP);
  cnd = cnd * cnd * (3.0 - 2.0 * cnd);
  vec2 tight = uFrom.xy + aMark.xy * uFrom.z + vec2(sin(uTime * 1.3 + aSeed.x * 7.0), cos(uTime * 1.1 + aSeed.x * 5.0)) * 0.9;
  posE = mix(posE, mix(drift, tight, cnd), uGather);
  alphaE = mix(alphaE, mix(0.16 + 0.3 * depth, 0.92, cnd), uGather);
  sizeE = mix(sizeE, mix(0.9 + 1.4 * aSeed.z, 2.4, cnd), uGather);

  // Working: each point lands on the page when the build reaches it, and leaves at the end.
  vec4 pg = mix(aPageA, aPageB, uVariant);
  float c = uCycle;
  float head = c / 0.6;
  float on = step(0.0, pg.z);
  float land = smoothstep(pg.z, pg.z + 0.1, head) * on;
  float leave = smoothstep(0.86 + pg.z * 0.06, 0.92 + pg.z * 0.08, c);
  float a = land * (1.0 - leave);
  a = a * a * (3.0 - 2.0 * a);
  // Fresh: just landed, the agent's colour for a moment.
  float fresh = (land - smoothstep(pg.z + 0.1, pg.z + 0.32, head)) * (1.0 - leave);
  vec2 target = uBox.xy + pg.xy * uBox.z + vec2(sin(uTime * 1.3 + aSeed.x * 7.0), cos(uTime * 1.1 + aSeed.x * 5.0)) * 0.6;
  // Waiting points gather loosely about the page, and go back to the field between builds.
  float gather = smoothstep(0.0, 0.15, c) * (1.0 - smoothstep(0.88, 1.0, c)) * on;
  vec2 wait = mix(drift, target, 0.3 * gather) + wander(t * 1.2, aSeed.x * 2.0) * 10.0 * gather;
  vec2 d = target - wait;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 posW = mix(wait, target, a) + side * sin(a * PI) * length(d) * 0.2 * (aSeed.w - 0.5);
  float alphaW = mix(mix(0.06 + 0.16 * depth, 0.14 + 0.2 * depth, on), 0.9, a);
  float sizeW = mix(0.9 + 1.1 * aSeed.z, 1.9, a) + fresh * 0.9;
  float tintW = max(fresh, pg.w * a * 0.85);

  // Failed: where it rests, faint and red; only about half the points show.
  vec2 posF = home;
  float alphaF = (0.07 + 0.15 * depth) * step(0.5, fract(aSeed.x * 3.17));
  float sizeF = 0.9 + 1.1 * aSeed.z;

  vec2 pos = (posE * uW.x + posW * uW.y + posF * uW.z) / sum;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  gl_PointSize = (sizeE * uW.x + sizeW * uW.y + sizeF * uW.z) / sum * mix(0.75, 1.0, depth) * uDpr;
  vAlpha = (alphaE * uW.x + alphaW * uW.y + alphaF * uW.z) / sum;
  vTint = (aMark.w * 0.8 * uW.x + tintW * uW.y) / sum;
  vDanger = uW.z / sum;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform float uOpacity;
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float alpha = smoothstep(0.5, 0.15, d) * vAlpha * uOpacity;
  gl_FragColor = vec4(mix(mix(uColor, uAccent, vTint), uDanger, vDanger * 0.85), alpha);
}`;

/** How long one page takes: built over the first 60%, held, let go in the last 14%. */
const PERIOD = 11;
const MODES: PaneMode[] = ["empty", "working", "failed"];

/**
 * `count` points along the page's strokes (three's SVGLoader parses the SVG; Path.getSpacedPoints
 * spaces them), shared out by stroke length: [x, y, when it lands, accent], in box units.
 */
function pagePoints(svg: string, count: number, rand: () => number) {
  const strokes = new SVGLoader().parse(svg).paths.flatMap((p) => {
    const node = p.userData?.node as Element;
    const order = Number(node.getAttribute("data-order") ?? 0), accent = node.hasAttribute("data-accent") ? 1 : 0;
    const width = Number(node.getAttribute("stroke-width") ?? 2.5);
    return p.subPaths.map((path) => ({ path, order, accent, width, len: path.getLength() * (1 + width / 8) }));
  });
  const total = strokes.reduce((a, s) => a + s.len, 0);
  const out: [number, number, number, number][] = [];
  for (const s of strokes) {
    const n = Math.max(2, Math.round((s.len / total) * count));
    s.path.getSpacedPoints(n - 1).forEach((v, k) => {
      const across = (rand() - 0.5) * (s.width * 0.8);
      // Along a stroke the build sweeps in its direction.
      out.push([(v.x + (rand() - 0.5) * 0.6) / 1000, (v.y + across) / 1000, s.order + (k / n) * 0.04, s.accent]);
    });
  }
  // Shuffled, so the two pages don't hand the same points out in the same order.
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function createPaneField(container: HTMLElement, opts: { count: number; still: boolean; mode: PaneMode | null }): PaneField {
  // Straight after the boot scene: carry on from its points. Read before the renderer is taken from it.
  let intro = handoff.active && handoff.mark && !opts.still ? { mark: handoff.mark, p: handoff.progress } : null;
  let alive = true, revoked = false;
  const lease = borrowRenderer(container, () => { revoked = true; alive = false; pause(); }, "pane");
  const renderer = lease.renderer;
  const scene = new Scene();
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);
  const count = opts.count;
  // Seeded, so the field looks the same every time.
  MathUtils.seededRandom(0x0e0e);
  const rand = () => MathUtils.seededRandom();

  const start = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  const mark = new Float32Array(count * 4);
  const pageA = new Float32Array(count * 4);
  const pageB = new Float32Array(count * 4);
  const onPage = Math.round(count * 0.78);
  const [ptsA, ptsB] = PAGES.map((s) => pagePoints(s, onPage, rand));
  for (let i = 0; i < count; i++) {
    start.set([rand() * 2.2 - 0.1, rand() * 2.2 - 0.1, rand()], i * 3);
    seed.set([rand() * 6.283, 0.08 + rand() * 0.22, rand(), rand()], i * 4);
    const [mx, my] = markPoint(rand);
    // About half the points make the loose mark; the rest stay in the field. y flips: the camera's y points down.
    mark.set([mx, -my, rand() < 0.5 ? 1 : 0, rand() < 0.05 ? 1 : 0], i * 4);
    pageA.set(ptsA[i] ?? [0, 0, -1, 0], i * 4);
    pageB.set(ptsB[i] ?? [0, 0, -1, 0], i * 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("aStart", new BufferAttribute(start, 3));
  geometry.setAttribute("aSeed", new BufferAttribute(seed, 4));
  geometry.setAttribute("aMark", new BufferAttribute(mark, 4));
  geometry.setAttribute("aPageA", new BufferAttribute(pageA, 4));
  geometry.setAttribute("aPageB", new BufferAttribute(pageB, 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.boundingSphere = null;

  const uniforms = {
    uTime: { value: 8 },
    uDpr: { value: 1 },
    uHalf: { value: [1, 1] as [number, number] },
    uW: { value: [0, 0, 0] as [number, number, number] },
    uCenter: { value: [0, 0] as [number, number] },
    uRadius: { value: 50 },
    uBox: { value: [0, 0, 1] as [number, number, number] },
    uCycle: { value: 0 },
    uVariant: { value: 0 },
    uPointer: { value: [0, 0] as [number, number] },
    uPointerOn: { value: 0 },
    uGather: { value: 0 },
    uBootP: { value: 1 },
    uFrom: { value: [0, 0, 1] as [number, number, number] },
    uColor: { value: new Color(0x222222) },
    uAccent: { value: new Color(0x3b6ff5) },
    uDanger: { value: new Color(0xd04030) },
    uOpacity: { value: 0 },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, depthTest: false, blending: NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  let mode: PaneMode | null = null;
  let w = 0, h = 0, visible = true;
  let mark0: [number, number, number] | null = null;
  let pointerGoal = 0;
  let exhale = 0; // 1..0: the handover's breath out, once the mark is whole
  const resize = () => {
    if (revoked) return;
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    const dpr = Math.min(view().devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uDpr.value = dpr;
    camera.left = 0; camera.right = w; camera.top = 0; camera.bottom = h;
    camera.updateProjectionMatrix();
    uniforms.uHalf.value = [w / 2, h / 2];
    if (!mark0) uniforms.uCenter.value = [w / 2, h * 0.4];
    wake();
  };
  // The pane can move into its own window (src/ui/popout.ts): frames, listeners and the size come from the window it is in.
  const view = () => (container.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  let bound: (Window & typeof globalThis) | null = null;
  const bind = () => {
    const v = view();
    if (v === bound) return;
    pause();
    if (bound) { bound.document.removeEventListener("visibilitychange", onVis); bound.removeEventListener("pointermove", onMove); }
    bound = v;
    v.document.addEventListener("visibilitychange", onVis);
    if (!opts.still) v.addEventListener("pointermove", onMove, { passive: true });
    wake();
  };
  const unwatch = watchLayout(container, () => { bind(); resize(); });

  // Frames: at most ~60 a second, none while out of sight, none once the scene is at rest.
  let raf = 0, rafIn: Window | null = null, acc = 0, resting = false;
  const timer = new Timer();
  const goalW = () => MODES.map((m) => (m === mode ? 1 : 0));
  const settle = () => {
    // Reduced motion: the state as it ends up, with a page fully built.
    const g = goalW();
    if (mode) uniforms.uW.value = g as [number, number, number];
    uniforms.uOpacity.value = mode ? 1 : 0;
    uniforms.uCycle.value = 0.75;
    uniforms.uPointerOn.value = 0;
  };
  const draw = () => { if (w && h && !revoked) renderer.render(scene, camera); };
  const frame = () => {
    raf = rafIn!.requestAnimationFrame(frame);
    timer.update(); // its own clock: a popped-out pane's frame times count from another origin
    acc += Math.min(0.1, timer.getDelta());
    if (acc < 1 / 62) return;
    const step = acc; acc = 0;
    if (!w || !h) return;
    const g = goalW();
    const W = uniforms.uW.value;
    let moving = false;
    if (mode) for (let i = 0; i < 3; i++) { W[i] = MathUtils.damp(W[i], g[i], 2.2, step); if (Math.abs(g[i] - W[i]) > 0.002) moving = true; else W[i] = g[i]; }
    const op = mode ? 1 : 0;
    uniforms.uOpacity.value = MathUtils.damp(uniforms.uOpacity.value, op, mode ? 2.5 : 6, step);
    if (Math.abs(op - uniforms.uOpacity.value) > 0.002) moving = true;
    uniforms.uPointerOn.value = MathUtils.damp(uniforms.uPointerOn.value, pointerGoal, 1.5, step);
    if (uniforms.uGather.value > 0) {
      // The handover: the boot's mark completes (quickly; the boot is done), then breathes out over ~2.6 s.
      uniforms.uBootP.value = MathUtils.damp(uniforms.uBootP.value, 1, 4, step);
      if (uniforms.uBootP.value > 0.97) exhale = Math.max(0, exhale - step / 2.6);
      uniforms.uGather.value = exhale > 0 ? MathUtils.smoothstep(exhale, 0, 1) : 0;
      moving = true;
    }
    if (W[1] > 0) {
      uniforms.uCycle.value += step / PERIOD;
      if (uniforms.uCycle.value >= 1) { uniforms.uCycle.value -= 1; uniforms.uVariant.value = 1 - uniforms.uVariant.value; }
    }
    // A still state at rest: draw this frame and stop until something changes.
    const still = mode === "failed" || !mode;
    if (still) {
      if (moving) uniforms.uTime.value += step * (1 - W[2]);
    } else uniforms.uTime.value += step;
    draw();
    if (still && !moving) { resting = true; pause(); }
  };
  function run() {
    if (!alive || raf || !visible || view().document.visibilityState !== "visible") return;
    if (opts.still) { settle(); draw(); return; }
    if (resting) return;
    rafIn = view();
    // three's Timer: frame deltas, reset after a hidden page so the first one isn't huge.
    timer.disconnect();
    timer.connect(rafIn.document);
    timer.reset();
    raf = rafIn.requestAnimationFrame(frame);
  }
  function pause() { if (raf) rafIn?.cancelAnimationFrame(raf); raf = 0; }
  /** Something changed: draw again (and run, unless the scene is still). */
  function wake() { resting = false; run(); }
  function onVis() { if (view().document.visibilityState === "visible") wake(); else pause(); }
  function onMove(e: PointerEvent) {
    const r = container.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
    if (inside) uniforms.uPointer.value = [x, y];
    pointerGoal = inside && mode === "empty" ? 1 : 0;
  }
  const api: PaneField = {
    setMode(next) {
      if (next === mode) return;
      if (intro) {
        const from = intro;
        intro = null;
        if (next === "empty") {
          // Seamless: the same mark in the same place at full strength, this very frame.
          uniforms.uW.value = [1, 0, 0];
          uniforms.uOpacity.value = 1;
          uniforms.uFrom.value = [...from.mark];
          uniforms.uBootP.value = from.p;
          uniforms.uGather.value = 1;
          exhale = 1;
        }
      }
      if (next === "working" && mode !== "working") { uniforms.uCycle.value = 0; }
      // From nothing, start in the new state's layout rather than morphing out of the last one.
      if (next && uniforms.uOpacity.value < 0.02) uniforms.uW.value = MODES.map((m) => (m === next ? 1 : 0)) as [number, number, number];
      mode = next;
      if (mode !== "empty") pointerGoal = 0;
      wake();
    },
    setMark(x, y, r) { mark0 = [x, y, r]; uniforms.uCenter.value = [x, y]; uniforms.uRadius.value = r; if (opts.still) wake(); },
    setBox(x, y, bw) { uniforms.uBox.value = [x, y, bw]; if (opts.still || mode === "failed") wake(); },
    setColors(fg, accent, danger, dark) {
      uniforms.uColor.value.copy(cssColor(fg));
      uniforms.uAccent.value.copy(cssColor(accent));
      uniforms.uDanger.value.copy(cssColor(danger));
      material.blending = dark ? AdditiveBlending : NormalBlending;
      material.needsUpdate = true;
      wake();
    },
    setVisible(v) { if (v === visible) return; visible = v; if (v) wake(); else pause(); },
    dispose() {
      alive = false;
      pause();
      bound?.document.removeEventListener("visibilitychange", onVis);
      bound?.removeEventListener("pointermove", onMove);
      unwatch();
      timer.dispose();
      geometry.dispose();
      material.dispose();
      lease.release();
    },
  };
  // The first state before the first frame, so no frame is ever drawn without it.
  api.setMode(opts.mode);
  bind();
  resize();
  return api;
}

