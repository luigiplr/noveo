// A site, in the factory's points (Project settings › Sites, the Publish card): a turning globe that is the site.
// Live, rings go out from it in the ok colour; publishing, points stream into it; a failed deploy
// turns it red; never published, it stays grey and still-ish. One THREE.Points draw call with the
// motion in the shader; the summary moves it between states with set().
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "./sceneLoop";
import { cssColor, mulberry } from "./voidField";
import { EARTH_GLSL, earthPoints } from "./earth";

const GLOBE = 0, RING = 1, FLOW = 2, FIELD = 3;

/** Each 0..1, eased toward by the frame loop. */
export type SiteStage = { live: number; busy: number; error: number };

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
uniform float uLive;
uniform float uBusy;
uniform float uError;
attribute vec4 aData;   // kind, then a unit vector (globe) or angle, ring, seed
varying float vAlpha;
varying float vTint;
const float PI = 3.14159265;
${EARTH_GLSL}
void main() {
  float kind = aData.x;
  vec2 c = uSize * 0.5;
  float R = min(uSize.x, uSize.y) * 0.3;
  float t = uTime;
  vec2 p = vec2(0.0); float a = 0.0; float s = 1.6; vTint = 0.0;
  if (kind < 0.5) {                 // the earth (earth.ts), turning faster while publishing; kind 0.3 is land
    vec3 v = earthTurn(aData.yzw, t * (1.0 + 2.3 * uBusy)), e = earthLook(v, kind > 0.2 ? 1.0 : 0.0);
    p = c + vec2(v.x, -v.y) * R;
    a = e.x * (0.55 + 0.45 * max(uLive, uError));
    vTint = max(uLive, uError) * (0.5 + 0.5 * v.z) * 0.9;
    s = 1.6 * e.y;
  } else if (kind < 1.5) {          // rings going out while it's live
    float phase = fract(t * 0.22 + aData.z / 3.0);
    p = c + vec2(cos(aData.y), sin(aData.y) * 0.92) * R * (1.08 + phase * 0.95);
    a = uLive * (1.0 - uError) * (1.0 - phase) * 0.42; vTint = 1.0; s = 1.4;
  } else if (kind < 2.5) {          // files streaming in while publishing
    float seed = aData.w;
    float u = fract(t * 0.55 + seed);
    vec2 from = vec2(0.0, uSize.y * (0.15 + 0.7 * fract(seed * 7.31)));
    p = mix(from, c, u * u) + vec2(0.0, sin(seed * 30.0 + t * 3.0) * uSize.y * 0.02);
    a = uBusy * sin(PI * u) * 0.9; vTint = 0.4; s = 1.4 + seed;
  } else {                          // a faint field behind, in the dark
    p = aData.yz * uSize + vec2(sin(t * 0.3 + aData.w * 6.0), cos(t * 0.25 + aData.y * 4.0)) * 2.0;
    a = 0.09; s = 1.1;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uOk;
uniform vec3 uBad;
uniform float uError;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  vec3 tint = mix(uOk, uBad, clamp(uError, 0.0, 1.0));
  gl_FragColor = vec4(mix(uColor, tint, clamp(vTint, 0.0, 1.0)), (1.0 - smoothstep(0.25, 0.5, d)) * vAlpha);
}`;

export function createSiteScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; ok: string; bad: string; stage: SiteStage }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x5173);
  const data: number[] = [];
  for (const [x, y, z, land] of earthPoints(700, rand)) data.push(GLOBE + land * 0.3, x, y, z);
  for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 64; i++) data.push(RING, (i / 64) * Math.PI * 2, ring, 0);
  for (let i = 0; i < 36; i++) data.push(FLOW, 0, 0, rand());
  if (opts.dark) for (let i = 0; i < 40; i++) data.push(FIELD, rand(), rand(), rand());

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    uTime: { value: 2.1 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uLive: { value: opts.stage.live }, uBusy: { value: opts.stage.busy }, uError: { value: opts.stage.error },
    uColor: { value: cssColor(opts.fg, !opts.dark) }, uOk: { value: cssColor(opts.ok, !opts.dark) }, uBad: { value: cssColor(opts.bad, !opts.dark) },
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
  // A small picture beside text: 24 fps is plenty.
  const loop = sceneLoop(container, (dt) => {
    uniforms.uTime.value += dt;
    ease(uniforms.uLive, target.live, dt); ease(uniforms.uBusy, target.busy, dt); ease(uniforms.uError, target.error, dt);
    draw();
  }, { still: opts.still, fps: 24 });
  if (opts.still) draw();
  return {
    set(stage: SiteStage) {
      target = stage;
      if (!opts.still) return;
      uniforms.uLive.value = stage.live; uniforms.uBusy.value = stage.busy; uniforms.uError.value = stage.error;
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
