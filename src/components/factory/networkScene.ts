// The Network dialog's picture (NetworkRelayDialog.tsx), in the factory's points: this tab (the
// mark) on the left, the site on the right, and a wall between them. A stream of points heads
// straight for the site, reaches the wall and falls apart (the browser blocks it); a second
// stream, in the agent's blue, arcs over the wall and lands (the extension or the Relay making the
// request instead). One THREE.Points draw call; the motion is all in the shader. A renderer of its
// own, made when the dialog opens and let go when it closes. Imported only with the dialog.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, markPoint, mulberry } from "./voidField";

const NODE = 0, SITE = 1, WALL = 2, BLOCKED = 3, BRIDGE = 4, FIELD = 5;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aData;   // x, y (for nodes and the wall: where; for streams: unused), z: kind, w: seed
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float kind = aData.z, seed = aData.w;
  vec2 tab = vec2(uSize.x * 0.17, uSize.y * 0.56);
  vec2 site = vec2(uSize.x * 0.83, uSize.y * 0.56);
  float wallX = uSize.x * 0.5;
  vec2 p = aData.xy; float a = 0.75; float s = 1.6; vTint = 0.0; vDanger = 0.0;
  float t = fract(uTime * (0.16 + 0.08 * fract(seed * 7.1)) + seed);
  if (kind < 0.5) {            // the tab: the mark, breathing a little
    p = tab + aData.xy * (1.0 + 0.03 * sin(uTime * 1.6 + seed * 6.0)); a = 0.85; s = 1.8;
  } else if (kind < 1.5) {     // the site: a ring
    p = site + aData.xy; a = 0.7; s = 1.7;
  } else if (kind < 2.5) {     // the wall, faintly red, shimmering where it is hit
    float hit = exp(-pow((aData.y - tab.y) / 10.0, 2.0)) * (0.5 + 0.5 * sin(uTime * 9.0 + seed * 20.0));
    p = vec2(wallX + aData.x, aData.y); a = 0.35 + 0.45 * hit; s = 1.5; vDanger = 0.6 + 0.4 * hit;
  } else if (kind < 3.5) {     // straight at the site, stopped at the wall: it scatters and fades
    float stopAt = (wallX - tab.x - 6.0) / (site.x - tab.x);
    float along = min(t, stopAt);
    p = mix(tab, site, along) + vec2(0.0, (fract(seed * 13.7) - 0.5) * 6.0);
    float past = max(0.0, t - stopAt) / (1.0 - stopAt);
    p += vec2(-past * 26.0, (fract(seed * 3.3) - 0.5) * past * 60.0);
    a = 0.7 * (1.0 - smoothstep(0.0, 0.6, past)) * smoothstep(0.0, 0.08, t); s = 1.5; vDanger = smoothstep(0.0, 0.2, past) * 0.7;
  } else if (kind < 4.5) {     // over the wall and down to the site, in the agent's blue
    vec2 c = vec2(wallX, uSize.y * 0.12);
    vec2 q = mix(mix(tab, c, t), mix(c, site, t), t);
    p = q + vec2(0.0, (fract(seed * 5.9) - 0.5) * 5.0);
    a = 0.9 * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.92, 1.0, t)); s = 1.7 + 0.6 * fract(seed * 11.0); vTint = 1.0;
  } else {                     // a still field behind
    p = aData.xy + vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + seed * 4.0)) * 3.0; a = 0.12; s = 1.2;
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(mix(mix(uColor, uAccent, vTint), uDanger, vDanger), smoothstep(0.5, 0.15, d) * vAlpha);
}`;

export function createNetworkScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; danger: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  const w = container.clientWidth || 400, h = container.clientHeight || 140;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const camera = new OrthographicCamera(0, w, 0, h, -10, 10);

  const rand = mulberry(0x0ee0);
  const data: number[] = [];
  const add = (x: number, y: number, kind: number) => data.push(x, y, kind, rand());
  const r = Math.min(w, h) * 0.2;
  for (let i = 0; i < 260; i++) { const [mx, my] = markPoint(rand); add(mx * r, -my * r, NODE); }
  for (let i = 0; i < 140; i++) { const a = rand() * Math.PI * 2, k = r * (0.85 + rand() * 0.15); add(Math.cos(a) * k, Math.sin(a) * k, SITE); }
  for (let i = 0; i < 40; i++) { const a = rand() * Math.PI * 2; add(Math.cos(a) * r * 0.45 * rand(), Math.sin(a) * r * 0.2, SITE); } // a meridian's hint inside the ring
  for (let i = 0; i < 160; i++) add((rand() - 0.5) * 3, h * 0.22 + rand() * h * 0.7, WALL);
  for (let i = 0; i < 120; i++) add(0, 0, BLOCKED);
  for (let i = 0; i < 180; i++) add(0, 0, BRIDGE);
  for (let i = 0; i < 160; i++) add(rand() * w, rand() * h, FIELD);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    uTime: { value: 3 }, uDpr: { value: dpr }, uSize: { value: [w, h] as [number, number] },
    uColor: { value: cssColor(opts.fg) as Color }, uAccent: { value: cssColor(opts.accent) as Color }, uDanger: { value: cssColor(opts.danger) as Color },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    uniforms.uTime.value += Math.min(0.1, (now - last) / 1000);
    last = now;
    renderer.render(scene, camera);
    if (!opts.still) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return {
    dispose() {
      cancelAnimationFrame(raf);
      geometry.dispose();
      material.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
