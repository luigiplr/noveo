// The sign-in warning's picture (OAuthWarningDialog.tsx), in the factory's points: a scatter
// gathers into a warning triangle with its mark, in the warn colour, and a slow band of light
// passes over it. One THREE.Points draw call, the motion all in the shader; a renderer of its
// own, made when the dialog opens and let go when it closes. Imported only with the dialog.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aShape;  // x, y: target in units of the shape's size (0,0 its centre), z: 1 for the shape, 0 for the field; w: seed
attribute vec2 aFrom;   // where it starts, as fractions of the picture
varying float vAlpha;
varying float vWarm;
void main() {
  float seed = aShape.w;
  float k = min(uSize.x, uSize.y) * 0.36;
  vec2 c = uSize * vec2(0.5, 0.54);
  vec2 drift = vec2(sin(uTime * 0.7 + seed * 40.0), cos(uTime * 0.6 + seed * 31.0)) * 2.2;
  vec2 from = aFrom * uSize;
  if (aShape.z > 0.5) {
    // Gather: each point a little after the last, eased.
    float g = clamp((uTime - 0.15 - fract(seed * 7.3) * 0.7) / 0.9, 0.0, 1.0);
    g = g * g * (3.0 - 2.0 * g);
    vec2 to = c + aShape.xy * k + drift * 0.35;
    vec2 p = mix(from, to, g);
    // A band of light across the shape, left to right, every few seconds.
    float band = exp(-pow((aShape.x - (fract(uTime * 0.22) * 3.0 - 1.5)) / 0.18, 2.0));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = (1.6 + 0.9 * band) * uDpr;
    vAlpha = mix(0.15, 0.55 + 0.4 * band, g);
    vWarm = 1.0;
  } else {
    vec2 p = from + drift * 3.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = 1.2 * uDpr;
    vAlpha = 0.1 + 0.08 * sin(uTime * 0.9 + seed * 50.0);
    vWarm = step(0.85, fract(seed * 13.1));
  }
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uWarn;
varying float vAlpha;
varying float vWarm;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(uColor, uWarn, vWarm), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha);
}`;

/** `n` points along a polyline, in order, with a little spread across it. */
function along(pts: [number, number][], n: number, rand: () => number, spread: number, out: number[]) {
  const segs = pts.slice(1).map((q, i) => [pts[i], q, Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1])] as const);
  const total = segs.reduce((a, s) => a + s[2], 0);
  for (let i = 0; i < n; i++) {
    let d = rand() * total;
    const s = segs.find((x) => (d -= x[2]) <= 0) ?? segs[segs.length - 1];
    const f = 1 + d / s[2];
    const [a, b] = [s[0], s[1]];
    out.push(a[0] + (b[0] - a[0]) * f + (rand() - 0.5) * spread, a[1] + (b[1] - a[1]) * f + (rand() - 0.5) * spread, 1, rand());
  }
}

export function createWarningScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; warn: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x3a2e);
  const shape: number[] = [];
  // The triangle (y down), its corners slightly rounded by cutting them.
  const top: [number, number] = [0, -0.62], right: [number, number] = [0.7, 0.56], left: [number, number] = [-0.7, 0.56];
  const cut = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const t = 0.07;
  along([cut(top, right, t), cut(right, top, t), cut(right, left, t), cut(left, right, t), cut(left, top, t), cut(top, left, t), cut(top, right, t)], 620, rand, 0.035, shape);
  // The mark: a bar and a dot.
  along([[0, -0.24], [0, 0.18]], 120, rand, 0.06, shape);
  for (let i = 0; i < 46; i++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.055; shape.push(Math.cos(a) * r, 0.34 + Math.sin(a) * r, 1, rand()); }
  // A faint field behind.
  for (let i = 0; i < 220; i++) shape.push(0, 0, 0, rand());
  const n = shape.length / 4;
  const from = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) from.set([rand(), rand()], i * 2);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aShape", new BufferAttribute(new Float32Array(shape), 4));
  geometry.setAttribute("aFrom", new BufferAttribute(from, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  const uniforms = {
    uTime: { value: opts.still ? 30 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg) }, uWarn: { value: cssColor(opts.warn) },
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

  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    uniforms.uTime.value += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    draw();
    raf = document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
  };
  const onVis = () => { if (!opts.still && !raf && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", onVis);
  if (!opts.still) raf = requestAnimationFrame(frame);
  return {
    dispose() {
      cancelAnimationFrame(raf);
      watch.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      geometry.dispose();
      material.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
