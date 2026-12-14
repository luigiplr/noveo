// Push to GitHub, in the factory's points: the project as a stack of files on the left, the
// repository as a ring on the right, a faint bridge between them. While GitHub isn't connected a
// pulse runs along the bridge; once it is, the bridge holds. A chosen repository lights up, a push
// streams the files across on an arc, and when it lands they settle inside the ring. One THREE.Points
// draw call with the motion in the shader; the dialog moves it between states with set().
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "./sceneLoop";
import { cssColor, mulberry } from "./voidField";

const FILE = 0, RING = 1, BRIDGE = 2, FLOW = 3, INSIDE = 4, FIELD = 5;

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
vec2 left() { return vec2(uSize.x * 0.27, uSize.y * 0.52); }
vec2 right() { return vec2(uSize.x * 0.73, uSize.y * 0.52); }
vec2 arc(float u) {
  vec2 a = left() + vec2(uSize.y * 0.15, 0.0), b = right() - vec2(uSize.y * 0.2, 0.0);
  vec2 c = (a + b) * 0.5 - vec2(0.0, uSize.y * 0.2);
  return mix(mix(a, c, u), mix(c, b, u), u);
}
void main() {
  float kind = aData.x, A = aData.y, B = aData.z, seed = aData.w;
  float H = uSize.y;
  vec2 p = vec2(0.0); float a = 0.0; float s = 1.6; vTint = 0.0;
  if (kind < 0.5) {                 // the project: three stacked pages of dots
    float page = floor(B);
    vec2 off = vec2(page * 0.035, -page * 0.035) * H;
    p = left() + off + vec2((A - 0.5) * H * 0.2, (fract(B) - 0.5) * H * 0.26);
    // While pushing, rows light in turn, as if read out.
    float row = fract(B);
    float read = uFlow * smoothstep(0.08, 0.0, abs(fract(uTime * 0.5) - row));
    a = (0.3 + 0.12 * page) + 0.45 * read; vTint = read; s = 1.5;
  } else if (kind < 1.5) {          // the repository: a ring, slowly turning, lit once chosen
    float r = H * (0.17 + 0.004 * sin(A * 5.0 + uTime));
    float aa = A + uTime * 0.08;
    p = right() + vec2(cos(aa), sin(aa)) * r;
    float dash = step(0.5, fract(A * 9.0 / PI)) * (1.0 - uRepo);
    a = (0.18 + 0.5 * uRepo + 0.2 * uDone) * (1.0 - 0.6 * dash); vTint = 0.6 * uRepo + 0.4 * uDone; s = 1.6 + 0.3 * uDone;
  } else if (kind < 2.5) {          // the bridge; a pulse runs along it until GitHub is connected
    p = arc(A);
    float pulse = smoothstep(0.08, 0.0, abs(A - fract(uTime * 0.45))) * (1.0 - uLink);
    a = 0.06 + 0.22 * uLink + 0.55 * pulse; vTint = pulse + 0.3 * uLink * uRepo; s = 1.3;
  } else if (kind < 3.5) {          // files in flight
    float u = fract(uTime * 0.42 + seed);
    vec2 q = arc(u);
    vec2 jit = vec2(sin(seed * 40.0 + uTime), cos(seed * 23.0 + uTime)) * H * 0.012;
    p = q + jit;
    a = uFlow * 0.9 * sin(PI * u); vTint = 1.0; s = 1.3 + seed;
  } else if (kind < 4.5) {          // files arrived: settled inside the ring
    float r = H * 0.13 * sqrt(B);
    float aa = A + uTime * 0.05;
    p = right() + vec2(cos(aa), sin(aa)) * r * (0.6 + 0.4 * uDone);
    a = 0.6 * uDone; vTint = 0.8 * uDone; s = 1.5;
  } else {                          // a faint drifting field behind
    p = vec2(A, B) * uSize + vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + A * 4.0)) * 3.0;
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
  for (let page = 0; page < 3; page++) for (let x = 0; x < 6; x++) for (let y = 0; y < 8; y++) data.push(FILE, x / 5, page + y / 7.999, rand());
  for (let i = 0; i < 96; i++) data.push(RING, (i / 96) * Math.PI * 2, 0, rand());
  for (let i = 0; i < 44; i++) data.push(BRIDGE, i / 43, 0, rand());
  for (let i = 0; i < 48; i++) data.push(FLOW, 0, 0, rand());
  for (let i = 0; i < 40; i++) data.push(INSIDE, rand() * Math.PI * 2, rand(), rand());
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
