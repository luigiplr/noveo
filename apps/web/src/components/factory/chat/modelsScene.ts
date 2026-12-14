// The model menu's empty state, in the factory's points: Noveo as a slowly turning ring in the
// middle, the providers it can use as small faint rings around it. One at a time a provider
// lights up and a spark arcs from it into the middle, which glows in the agent's blue: a source
// joining. One THREE.Points draw call, the loop in the shader; a renderer of its own, made when the
// picture shows and let go when it goes (the menu's popover is its own surface).
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

const CENTER = 0, SAT = 1, SPARK = 2, FIELD = 3;
/** Providers around the middle, and the seconds each one's turn takes. */
const N = 5, TURN = 2.4;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aData;   // kind, provider (satellites), angle (rings) or x (field), seed
varying float vAlpha;
varying float vTint;
const float PI = 3.14159265;
vec2 satAt(float k) {
  float a = k / ${N}.0 * 2.0 * PI - PI * 0.5 + 0.35;
  return uSize * 0.5 + vec2(cos(a) * uSize.x * 0.36, sin(a) * uSize.y * 0.33);
}
void main() {
  float kind = aData.x, k = aData.y, ang = aData.z, seed = aData.w;
  float H = uSize.y;
  float t = uTime / ${TURN};
  float cur = mod(floor(t), ${N}.0);
  float f = fract(t);
  float lit = smoothstep(0.0, 0.15, f) * (1.0 - smoothstep(0.82, 1.0, f));
  float arrived = smoothstep(0.5, 0.62, f) * (1.0 - smoothstep(0.82, 1.0, f));
  vec2 c = uSize * 0.5;
  vec2 p = c; float a = 0.5; float s = 1.6; vTint = 0.0;
  if (kind < 0.5) {                 // Noveo, turning slowly; glows as a spark lands
    float r = H * (0.13 + 0.006 * sin(ang * 6.0 + uTime));
    float aa = ang + uTime * 0.12;
    p = c + vec2(cos(aa), sin(aa)) * r;
    a = 0.55 + 0.35 * arrived; vTint = arrived; s = 1.7 + 0.4 * arrived;
  } else if (kind < 1.5) {          // a provider: faint, lit on its turn
    float on = step(abs(k - cur), 0.1) * lit;
    p = satAt(k) + vec2(cos(ang), sin(ang)) * H * 0.055;
    a = 0.22 + 0.55 * on; vTint = 0.7 * on; s = 1.5;
  } else if (kind < 2.5) {          // the spark, from the lit provider into the middle, on a bend
    float u = clamp((f - 0.12 - seed * 0.14) / 0.42, 0.0, 1.0);
    vec2 from = satAt(cur);
    vec2 d = c - from;
    vec2 bend = (from + c) * 0.5 + vec2(-d.y, d.x) * 0.25;
    p = mix(mix(from, bend, u), mix(bend, c, u), u);
    a = 0.9 * step(0.001, u) * (1.0 - step(0.999, u)); vTint = 1.0; s = 1.4 + seed * 1.2;
  } else {                          // a faint drifting field behind
    p = vec2(ang, seed) * uSize + vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + ang * 4.0)) * 3.0;
    a = 0.1; s = 1.2;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(uColor, uAccent, vTint), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

export function createModelsScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x40de15);
  const data: number[] = [];
  for (let i = 0; i < 110; i++) data.push(CENTER, 0, (i / 110) * Math.PI * 2 + (rand() - 0.5) * 0.03, rand());
  for (let k = 0; k < N; k++) for (let i = 0; i < 34; i++) data.push(SAT, k, (i / 34) * Math.PI * 2, rand());
  for (let i = 0; i < 36; i++) data.push(SPARK, 0, 0, rand());
  if (opts.dark) for (let i = 0; i < 90; i++) data.push(FIELD, 0, rand(), rand());

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    // A still picture shows a provider just joined: its spark in, the middle glowing.
    uTime: { value: opts.still ? TURN * 0.68 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg, !opts.dark) }, uAccent: { value: cssColor(opts.accent, !opts.dark) },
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
    if (opts.still) draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  const loop = sceneLoop(container, (dt) => { uniforms.uTime.value += dt; draw(); }, { still: opts.still });
  if (opts.still) draw();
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
