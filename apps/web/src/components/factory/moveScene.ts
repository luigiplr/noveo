// The picture for moving a project between tabs (MoveProjectDialog.tsx), in the factory's points:
// two browser windows side by side, and the project's logo in points. Until the move it streams
// from the left window to the right one on a loop, a faint copy staying behind; on the move the
// whole logo flies across along an arc, each point a moment after the last, and stays. One
// THREE.Points draw call with the motion in the shader; a renderer of its own, made when the
// dialog opens and let go when it closes. Imported only with the dialog.
import { sceneLoop } from "./sceneLoop";
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";

const VERT = /* glsl */ `
uniform float uTime;
uniform float uSettle; // 0: the preview, points streaming left to right on a loop; 1: the logo gone across
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aShape; // x, y: offset in units of a tab's size; z: 0 the right tab, 1 the left tab, 2 the logo, 3 its ghost; w: seed
varying float vAlpha;
varying float vAccent;
const float PI = 3.14159;
// Where a logo point is on the way across (0 the left tab, 1 the right one), and how bright.
vec2 flight(float seed) {
  // The preview: each point sets off a little after the last, lands, fades, and starts again.
  float ph = fract(uTime / 2.6 - fract(seed * 7.3) * 0.22);
  float loopM = smoothstep(0.12, 0.78, ph);
  float loopA = smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.86, 1.0, ph));
  // The move: everything goes across once and stays, the points leaving in turn.
  float moveM = clamp(uSettle * 1.3 - fract(seed * 7.3) * 0.3, 0.0, 1.0);
  moveM = moveM * moveM * (3.0 - 2.0 * moveM);
  float k = smoothstep(0.0, 0.25, uSettle);
  return vec2(mix(loopM, moveM, k), mix(loopA, 1.0, k));
}
void main() {
  float seed = aShape.w;
  float k = min(uSize.x * 0.34, uSize.y * 0.78);
  vec2 left = uSize * vec2(0.26, 0.56), right = uSize * vec2(0.74, 0.56);
  vec2 drift = vec2(sin(uTime * 0.8 + seed * 40.0), cos(uTime * 0.7 + seed * 31.0)) * 1.4;
  vec2 p;
  float size = 1.4, alpha = 0.3, accent = 0.0;
  if (aShape.z < 1.5) {
    // A tab: the right one lights up as the logo arrives in it.
    float side = aShape.z;
    float lit = side > 0.5 ? 1.0 - uSettle : 0.35 + 0.65 * uSettle;
    p = (side > 0.5 ? left : right) + aShape.xy * k + drift * 0.25;
    alpha = 0.14 + 0.32 * lit;
    size = 1.3;
  } else if (aShape.z < 2.5) {
    vec2 f = flight(seed);
    float m = f.x;
    vec2 at = mix(left, right, m) + aShape.xy * k * 0.44;
    at.y += 0.06 * k;
    at.y -= sin(m * PI) * uSize.y * 0.2;
    float flying = sin(m * PI);
    // In flight a point streams out along the way it goes, and catches the accent.
    p = at + drift * (0.3 + 1.6 * flying) + vec2(-flying * 6.0 * fract(seed * 3.1), 0.0);
    size = 1.6 + 0.9 * flying;
    alpha = (0.5 + 0.4 * flying) * f.y;
    accent = flying;
  } else {
    // The logo's ghost in the left tab during the preview: it is still there until moved.
    p = left + aShape.xy * k * 0.44 + vec2(0.0, 0.06 * k) + drift * 0.3;
    alpha = 0.22 * (1.0 - smoothstep(0.0, 0.4, uSettle));
    size = 1.3;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = size * uDpr;
  vAlpha = alpha;
  vAccent = accent;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
varying float vAlpha;
varying float vAccent;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(uColor, uAccent, vAccent), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha);
}`;

/** `n` points along a closed polyline, with a little spread across it. */
function along(pts: [number, number][], n: number, rand: () => number, spread: number, kind: number, out: number[]) {
  const segs = pts.slice(1).map((q, i) => { const p = pts[i]!; return [p, q, Math.hypot(q[0] - p[0], q[1] - p[1])] as const; });
  const total = segs.reduce((a, s) => a + s[2], 0);
  for (let i = 0; i < n; i++) {
    let d = rand() * total;
    const s = segs.find((x) => (d -= x[2]) <= 0) ?? segs[segs.length - 1]!;
    const f = 1 + d / s[2];
    out.push(s[0][0] + (s[1][0] - s[0][0]) * f + (rand() - 0.5) * spread, s[0][1] + (s[1][1] - s[0][1]) * f + (rand() - 0.5) * spread, kind, rand());
  }
}

/** A browser window (y down, centred on 0,0): rounded corners, its three dots, a tab and the address bar. */
function tab(kind: number, rand: () => number, out: number[]) {
  const w = 0.5, h = 0.36, r = 0.05;
  const arc = (cx: number, cy: number, a0: number) => Array.from({ length: 5 }, (_, i) => [cx + Math.cos(a0 + (i / 4) * Math.PI / 2) * r, cy + Math.sin(a0 + (i / 4) * Math.PI / 2) * r] as [number, number]);
  const frame: [number, number][] = [...arc(w - r, -h + r, -Math.PI / 2), ...arc(w - r, h - r, 0), ...arc(-w + r, h - r, Math.PI / 2), ...arc(-w + r, -h + r, Math.PI)];
  frame.push(frame[0]!);
  along(frame, 560, rand, 0.01, kind, out);
  // The tab strip's bottom edge, and the open tab rising from it.
  along([[-w, -h + 0.13], [-w + 0.2, -h + 0.13], [-w + 0.22, -h + 0.04], [-w + 0.5, -h + 0.04], [-w + 0.52, -h + 0.13], [w, -h + 0.13]], 200, rand, 0.008, kind, out);
  // The address bar.
  along([[-w + 0.06, -h + 0.19], [w - 0.06, -h + 0.19], [w - 0.06, -h + 0.25], [-w + 0.06, -h + 0.25], [-w + 0.06, -h + 0.19]], 140, rand, 0.006, kind, out);
  // The window's three dots.
  for (const x of [-w + 0.05, -w + 0.095, -w + 0.14]) for (let i = 0; i < 14; i++) { const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 0.014; out.push(x + Math.cos(a) * d, -h + 0.075 + Math.sin(a) * d, kind, rand()); }
}

/** The logo (a 24-unit SVG path) as up to `n` points inside its shape, centred, a unit across. */
function logo(path: string, n: number, rand: () => number, out: number[]) {
  const S = 96;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.scale(S / 24, S / 24);
  g.fill(new Path2D(path));
  const px = g.getImageData(0, 0, S, S).data;
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < S && y < S && px[(y * S + x) * 4 + 3]! > 127;
  // Mostly the outline, so the shape reads; a sparser fill inside it.
  const edge: number[] = [], inside: number[] = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!filled(x, y)) continue;
    (filled(x - 1, y) && filled(x + 1, y) && filled(x, y - 1) && filled(x, y + 1) ? inside : edge).push(y * S + x);
  }
  const pick = (from: number[], count: number, kind: number) => {
    for (let i = 0; i < count && from.length; i++) {
      const at = from[Math.floor(rand() * from.length)]!;
      out.push((at % S) / S - 0.5 + (rand() - 0.5) / S, Math.floor(at / S) / S - 0.5 + (rand() - 0.5) / S, kind, rand());
    }
  };
  pick(edge, Math.round(n * 0.62), 2);
  pick(inside, Math.round(n * 0.38), 2);
  // The ghost: the same shape, fewer points, staying in the tab it starts in during the preview.
  pick(edge, Math.round(n * 0.3), 3);
}

export type MoveScene = { move(to: number, seconds: number): void; dispose(): void };

/** `from`: 0 to preview the move on a loop, 1 to show it done. move(1) sends the logo across for good. */
export function createMoveScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; path: string; from: number }): MoveScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x7ab5);
  const shape: number[] = [];
  tab(1, rand, shape);
  tab(0, rand, shape);
  logo(opts.path, 700, rand, shape);
  const n = shape.length / 4;
  const geometry = new BufferGeometry();
  geometry.setAttribute("aShape", new BufferAttribute(new Float32Array(shape), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  const uniforms = {
    // A still frame (reduced motion) catches the preview mid-flight.
    uTime: { value: opts.still ? 1.3 : 0 }, uSettle: { value: opts.from }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg) }, uAccent: { value: cssColor(opts.accent) },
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
    uniforms.uSize.value = [w, h];
    draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  // The move: uSettle eases toward `target` over `span` seconds.
  let target = opts.from, start = opts.from, t = 0, span = 1;
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    if (uniforms.uSettle.value !== target) {
      t = Math.min(1, t + dt / span);
      // Ease out: quick to set off, slow as it nears the step's mark.
      uniforms.uSettle.value = start + (target - start) * (1 - (1 - t) * (1 - t));
    }
    draw();
  }, { still: opts.still });
  return {
    move(to, seconds) {
      if (opts.still) { uniforms.uSettle.value = target = to; draw(); return; }
      start = uniforms.uSettle.value; target = to; t = 0; span = Math.max(0.1, seconds);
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
