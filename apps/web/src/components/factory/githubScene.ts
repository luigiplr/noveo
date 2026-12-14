// Save to GitHub, in the factory's points: the project as a file card on the left, the repository
// as a ring on the right, a bridge between them with a pulse running along it. The ring is open
// until a repository is chosen, then closes and lights; saving reads the card out line by line and
// streams it across; when it's saved a check mark draws inside the ring. One THREE.Points
// draw call with the motion in the shader; the dialog moves it between states with set().
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "./sceneLoop";
import { cssColor, mulberry } from "./voidField";

const CARD = 0, TEXT = 1, RING = 2, BRIDGE = 3, FLOW = 4, CHECK = 5, FIELD = 6;

/** How far along the push is: each 0..1, eased toward by the frame loop. */
export type GithubStage = { link: number; repo: number; flow: number; done: number };

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
uniform float uLink;
uniform float uRepo;
uniform float uFlow;
uniform float uDone;
attribute vec4 aData;   // kind, a, b, seed
varying float vAlpha;
varying float vTint;
const float PI = 3.14159265;
// Falls from 1 at d = 0 to 0 at d >= w (smoothstep needs its edges in order).
float near(float d, float w) { return 1.0 - smoothstep(0.0, w, d); }
vec2 cardC() { return vec2(uSize.x * 0.3, uSize.y * 0.5); }
vec2 cardHalf() { return vec2(0.15, 0.2) * uSize.y; }
vec2 ringC() { return vec2(uSize.x * 0.7, uSize.y * 0.5); }
float ringR() { return uSize.y * 0.21; }
vec2 arc(float u) {
  vec2 a = cardC() + vec2(cardHalf().x + uSize.y * 0.04, 0.0);
  vec2 b = ringC() - vec2(ringR() + uSize.y * 0.04, 0.0);
  vec2 c = (a + b) * 0.5 - vec2(0.0, uSize.y * 0.16);
  return mix(mix(a, c, u), mix(c, b, u), u);
}
void main() {
  float kind = aData.x, A = aData.y, B = aData.z, seed = aData.w;
  float H = uSize.y;
  float t = uTime;
  vec2 p = vec2(0.0); float a = 0.0; float s = 1.8; vTint = 0.0;
  if (kind < 0.5) {                 // the project: a file card's outline (A runs 0..1 round it)
    vec2 h = cardHalf();
    float per = 4.0 * (h.x + h.y), d = A * per;
    if (d < 2.0 * h.x) p = vec2(-h.x + d, -h.y);
    else if (d < 2.0 * h.x + 2.0 * h.y) p = vec2(h.x, -h.y + d - 2.0 * h.x);
    else if (d < 4.0 * h.x + 2.0 * h.y) p = vec2(h.x - (d - 2.0 * h.x - 2.0 * h.y), h.y);
    else p = vec2(-h.x, h.y - (d - 4.0 * h.x - 2.0 * h.y));
    p += cardC();
    a = 0.55 + 0.25 * uFlow; vTint = 0.35 * uFlow;
  } else if (kind < 1.5) {          // its lines of text; read out row by row while saving
    vec2 h = cardHalf();
    p = cardC() + vec2(-h.x * 0.62 + A * h.x * 1.24, -h.y * 0.55 + B * h.y * 0.37);
    float read = uFlow * near(abs(fract(t * 0.7) * 4.0 - B), 0.6);
    a = 0.32 + 0.6 * read; vTint = read; s = 1.6;
  } else if (kind < 2.5) {          // the repository: a ring, open until one is chosen
    float aa = A + t * 0.25;
    p = ringC() + vec2(cos(aa), sin(aa)) * ringR();
    float gap = near(abs(A - PI), 1.1) * (1.0 - uRepo);
    a = (0.4 + 0.35 * uRepo + 0.25 * uDone) * (1.0 - gap); vTint = 0.7 * uRepo + 0.3 * uDone; s = 1.8 + 0.4 * uDone;
  } else if (kind < 3.5) {          // the bridge, a pulse running along it until the save is done
    p = arc(A);
    float pulse = near(abs(A - fract(t * 0.35)), 0.1) * (1.0 - uFlow) * (1.0 - uDone);
    a = 0.18 + 0.22 * uLink + 0.6 * pulse; vTint = pulse * uLink + 0.3 * uDone; s = 1.6;
  } else if (kind < 4.5) {          // files in flight while saving
    float u = fract(t * 0.5 + seed);
    p = arc(u) + vec2(sin(seed * 40.0 + t * 2.0), cos(seed * 23.0 + t * 2.0)) * H * 0.018;
    a = uFlow * sin(PI * u); vTint = 1.0; s = 1.6 + seed * 1.2;
  } else if (kind < 5.5) {          // a check mark, drawn into the ring when it's saved
    vec2 k0 = vec2(-0.085, 0.0), k1 = vec2(-0.025, 0.06), k2 = vec2(0.09, -0.065);
    vec2 q = A < 0.35 ? mix(k0, k1, A / 0.35) : mix(k1, k2, (A - 0.35) / 0.65);
    p = ringC() + q * H;
    a = 0.95 * smoothstep(A, A + 0.15, uDone * 1.15); vTint = 1.0; s = 2.2;
  } else {                          // a faint drifting field behind
    p = vec2(A, B) * uSize + vec2(sin(t * 0.3 + seed * 6.0), cos(t * 0.25 + A * 4.0)) * 3.0;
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
  gl_FragColor = vec4(mix(uColor, uAccent, clamp(vTint, 0.0, 1.0)), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

export function createGithubScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; stage: GithubStage }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x6177);
  const data: number[] = [];
  for (let i = 0; i < 84; i++) data.push(CARD, i / 84, 0, rand());
  // Four lines of text, of different lengths.
  [0.95, 0.7, 0.85, 0.45].forEach((len, row) => { for (let i = 0; i <= Math.round(len * 9); i++) data.push(TEXT, i / 9, row, rand()); });
  for (let i = 0; i < 120; i++) data.push(RING, (i / 120) * Math.PI * 2, 0, rand());
  for (let i = 0; i < 56; i++) data.push(BRIDGE, i / 55, 0, rand());
  for (let i = 0; i < 48; i++) data.push(FLOW, 0, 0, rand());
  for (let i = 0; i < 30; i++) data.push(CHECK, i / 29, 0, rand());
  if (opts.dark) for (let i = 0; i < 90; i++) data.push(FIELD, rand(), rand(), rand());

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    uTime: { value: 1.3 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uLink: { value: opts.stage.link }, uRepo: { value: opts.stage.repo }, uFlow: { value: opts.stage.flow }, uDone: { value: opts.stage.done },
    uColor: { value: cssColor(opts.fg, !opts.dark) }, uAccent: { value: cssColor(opts.accent, !opts.dark) },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let target = opts.stage;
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

  const ease = (u: { value: number }, to: number, dt: number) => { u.value += (to - u.value) * Math.min(1, dt * 3); };
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    ease(uniforms.uLink, target.link, dt); ease(uniforms.uRepo, target.repo, dt);
    ease(uniforms.uFlow, target.flow, dt); ease(uniforms.uDone, target.done, dt);
    draw();
  }, { still: opts.still });
  if (opts.still) draw();
  return {
    set(stage: GithubStage) {
      target = stage;
      if (!opts.still) return;
      uniforms.uLink.value = stage.link; uniforms.uRepo.value = stage.repo; uniforms.uFlow.value = stage.flow; uniforms.uDone.value = stage.done;
      draw();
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
