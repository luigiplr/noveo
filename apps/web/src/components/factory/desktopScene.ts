// The phone interstitial's picture (DesktopGate.tsx), in the factory's points: a scatter gathers
// into a phone, the phone grows into a desktop screen on its stand, and lines of code type onto
// it in the agent colour. One THREE.Points draw call with the motion in the shader; a renderer
// of its own, made with the gate and let go when the visitor leaves it. It settles after a few
// seconds and stops drawing, so a phone isn't kept busy.
import { sceneLoop } from "./sceneLoop";
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";

/** Seconds until the picture is done: it draws one last frame here and stops. */
const SETTLED = 9;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aPhone;  // x, y: on the phone; z: 1 outline, 2 code, 0 field; w: seed
attribute vec2 aDesk;   // on the desktop screen
attribute vec2 aFrom;   // where it starts, as fractions of the picture
varying float vAlpha;
varying float vAgent;
float ease(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
void main() {
  float seed = aPhone.w;
  float k = min(uSize.x * 0.5, uSize.y * 0.62);
  vec2 c = uSize * 0.5;
  vec2 drift = vec2(sin(uTime * 0.7 + seed * 40.0), cos(uTime * 0.6 + seed * 31.0)) * 1.6;
  vec2 from = aFrom * uSize;
  float calm = 1.0 - ease((uTime - ${(SETTLED - 1.5).toFixed(1)}) / 1.5); // the drift dies down before it stops
  vec2 p;
  float size = 1.5;
  vAgent = 0.0;
  if (aPhone.z > 1.5) {
    // Code on the screen: each line typed left to right, after the screen has grown.
    float t = ease((uTime - 3.0 - (aDesk.y + 0.44) * 1.4 - (aDesk.x + 0.8) * 0.3) / 0.25);
    p = c + aDesk * k + drift * 0.15 * calm;
    vAlpha = t * 0.7;
    vAgent = step(0.6, fract(seed * 17.3));
  } else if (aPhone.z > 0.5) {
    float g = ease((uTime - 0.1 - fract(seed * 7.3) * 0.6) / 0.9);
    float m = ease((uTime - 1.9 - fract(seed * 3.1) * 0.25) / 1.0);
    vec2 to = mix(aPhone.xy, aDesk, m) * k;
    p = mix(from, c + to, g) + drift * 0.3 * calm;
    // A band of light across the outline, left to right, every few seconds.
    float band = exp(-pow((mix(aPhone.x, aDesk.x, m) - (fract(uTime * 0.2) * 3.4 - 1.7)) / 0.2, 2.0)) * calm;
    size = 1.6 + 0.9 * band;
    vAlpha = mix(0.12, 0.6 + 0.35 * band, g);
  } else {
    p = from + drift * 3.0 * calm;
    size = 1.2;
    vAlpha = 0.1 + 0.07 * sin(uTime * 0.9 + seed * 50.0) * calm;
    vAgent = step(0.88, fract(seed * 13.1));
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = size * uDpr;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAgent;
varying float vAlpha;
varying float vAgent;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(uColor, uAgent, vAgent), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha);
}`;

type Pt = [number, number];

/** A rounded rectangle as a closed polyline, clockwise from the top edge's middle (y down). */
function roundRect(x0: number, y0: number, x1: number, y1: number, r: number): Pt[] {
  const pts: Pt[] = [[(x0 + x1) / 2, y0]];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 6; i++) { const a = a0 + (i / 6) * (Math.PI / 2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  };
  corner(x1 - r, y0 + r, -Math.PI / 2);
  corner(x1 - r, y1 - r, 0);
  corner(x0 + r, y1 - r, Math.PI / 2);
  corner(x0 + r, y0 + r, Math.PI);
  pts.push([(x0 + x1) / 2, y0]);
  return pts;
}

/**
 * `n` points along a polyline, in order along it, with a little spread across. Two shapes
 * sampled with the same `n` pair up point for point, so one grows into the other smoothly.
 */
function along(pts: Pt[], n: number, rand: () => number, spread: number): Pt[] {
  const segs = pts.slice(1).map((q, i) => { const p = pts[i]!; return [p, q, Math.hypot(q[0] - p[0], q[1] - p[1])] as const; });
  const total = segs.reduce((a, s) => a + s[2], 0);
  const out: Pt[] = [];
  let si = 0, before = 0;
  for (let i = 0; i < n; i++) {
    const d = ((i + rand() * 0.8) / n) * total;
    while (si < segs.length - 1 && before + segs[si]![2] < d) before += segs[si++]![2];
    const [a, b, len] = segs[si]!;
    const f = Math.min(1, (d - before) / len);
    out.push([a[0] + (b[0] - a[0]) * f + (rand() - 0.5) * spread, a[1] + (b[1] - a[1]) * f + (rand() - 0.5) * spread]);
  }
  return out;
}

export function createDesktopScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; agent: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0xde5c);
  const phone: number[] = [], desk: number[] = [];
  const pair = (a: Pt[], b: Pt[], kind: number) => a.forEach((p, i) => { phone.push(p[0], p[1], kind, rand()); desk.push(...b[i]!); });
  // The outline: a phone's body grows into the screen's frame.
  pair(along(roundRect(-0.27, -0.52, 0.27, 0.52, 0.09), 560, rand, 0.025), along(roundRect(-0.92, -0.6, 0.92, 0.42, 0.05), 560, rand, 0.025), 1);
  // The phone's speaker slot and home bar become the stand's neck and foot.
  pair(along([[-0.07, -0.43], [0.07, -0.43]], 30, rand, 0.015), along([[0, 0.43], [0, 0.6]], 30, rand, 0.02), 1);
  pair(along([[-0.1, 0.44], [0.1, 0.44]], 70, rand, 0.015), along([[-0.3, 0.62], [0.3, 0.62]], 70, rand, 0.02), 1);
  // Lines of code on the screen, indented like a component; they start on it, and fade in.
  const lines: [number, number][] = [[0, 0.55], [0.1, 0.9], [0.2, 0.7], [0.2, 1.05], [0.1, 0.35], [0.1, 0.8], [0.2, 0.6], [0, 0.2]];
  lines.forEach(([indent, width], row) => {
    const x0 = -0.78 + indent, y = -0.44 + row * 0.1;
    for (const p of along([[x0, y], [x0 + width, y]], Math.round(width * 70), rand, 0.012)) { phone.push(0, 0, 2, rand()); desk.push(p[0], p[1]); }
  });
  // A faint field behind.
  for (let i = 0; i < 200; i++) { phone.push(0, 0, 0, rand()); desk.push(0, 0); }
  const n = phone.length / 4;
  const from = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) from.set([rand(), rand()], i * 2);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aPhone", new BufferAttribute(new Float32Array(phone), 4));
  geometry.setAttribute("aDesk", new BufferAttribute(new Float32Array(desk), 2));
  geometry.setAttribute("aFrom", new BufferAttribute(from, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  const uniforms = {
    uTime: { value: opts.still ? SETTLED : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg, !opts.dark) }, uAgent: { value: cssColor(opts.agent, !opts.dark) },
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

  const loop = sceneLoop(container, (dt) => { uniforms.uTime.value = Math.min(SETTLED, uniforms.uTime.value + dt); draw(); }, {
    still: opts.still,
    more: () => uniforms.uTime.value < SETTLED,
  });
  return {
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
