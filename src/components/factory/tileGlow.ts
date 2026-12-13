// A hover for a grid of tiles (Settings → Model's providers), in the factory's points: a short
// comet of points runs around the hovered tile's border, and a little dust twinkles where the
// pointer is. One canvas over the whole grid, one draw call; the ring glides from tile to tile,
// and the loop stops once nothing is hovered and it has faded out.
import { AdditiveBlending, BufferAttribute, BufferGeometry, MathUtils, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";

const RING = 150, DUST = 40;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uOn;
uniform vec4 uRect;     // x, y, w, h in px
uniform vec2 uMouse;
attribute vec2 aData;   // x: kind (0 ring, 1 dust), y: seed
varying float vAlpha;
void main() {
  float seed = aData.y;
  vec2 p; float a; float s;
  if (aData.x < 0.5) {
    // Around the border, clockwise from the top left; the comet's head goes round every 2.6 s.
    float w = uRect.z, h = uRect.w, per = 2.0 * (w + h);
    float e = seed * per;
    p = e < w ? vec2(e, 0.0) : e < w + h ? vec2(w, e - w) : e < 2.0 * w + h ? vec2(w - (e - w - h), h) : vec2(0.0, h - (e - 2.0 * w - h));
    p += uRect.xy;
    float d = fract(fract(uTime / 2.6) - seed);   // how far behind the head
    a = pow(1.0 - d, 4.0) * 0.9 + 0.06;
    s = 1.2 + 1.6 * pow(1.0 - d, 6.0);
    p += vec2(sin(seed * 91.0 + uTime * 3.0), cos(seed * 57.0 + uTime * 2.6)) * 0.6 * (1.0 - d);
  } else {
    // A little dust about the pointer, each mote rising and fading on its own clock.
    float k = fract(uTime * (0.35 + fract(seed * 7.0) * 0.4) + seed);
    float ang = seed * 6.2831 * 3.0;
    p = uMouse + vec2(cos(ang), sin(ang)) * (6.0 + 22.0 * fract(seed * 13.0)) + vec2(0.0, -14.0 * k);
    a = sin(k * 3.1416) * 0.45;
    s = 1.0 + fract(seed * 5.0);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = s * uDpr;
  vAlpha = a * uOn;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(uColor, (1.0 - smoothstep(0.1, 0.5, d)) * vAlpha);
}`;

export type TileGlow = { hover(rect: DOMRect | null, x?: number, y?: number): void; dispose(): void };

export function createTileGlow(container: HTMLElement, opts: { dark: boolean; color: string }): TileGlow {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  Object.assign(renderer.domElement.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
  container.appendChild(renderer.domElement);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x711e);
  const data = new Float32Array((RING + DUST) * 2);
  for (let i = 0; i < RING; i++) { data[i * 2] = 0; data[i * 2 + 1] = i / RING; }
  for (let i = RING; i < RING + DUST; i++) { data[i * 2] = 1; data[i * 2 + 1] = rand(); }
  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(data, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((RING + DUST) * 3), 3));
  const uniforms = {
    uTime: { value: 0 }, uDpr: { value: dpr }, uOn: { value: 0 },
    uRect: { value: [0, 0, 1, 1] as number[] }, uMouse: { value: [0, 0] as number[] },
    uColor: { value: cssColor(opts.color) },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let w = 0, h = 0;
  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  // Where the ring and dust are headed; the frame eases toward it.
  const goal = { on: 0, rect: [0, 0, 1, 1], mouse: [0, 0] };
  let placed = false, raf = 0, last = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    uniforms.uTime.value += dt;
    uniforms.uOn.value = MathUtils.damp(uniforms.uOn.value, goal.on, goal.on ? 10 : 6, dt);
    const r = uniforms.uRect.value, m = uniforms.uMouse.value;
    for (let k = 0; k < 4; k++) r[k] = MathUtils.damp(r[k], goal.rect[k], 14, dt);
    for (let k = 0; k < 2; k++) m[k] = MathUtils.damp(m[k], goal.mouse[k], 18, dt);
    renderer.render(scene, camera);
    raf = goal.on || uniforms.uOn.value > 0.01 ? requestAnimationFrame(frame) : 0;
    if (!raf) { uniforms.uOn.value = 0; renderer.render(scene, camera); }
  };

  return {
    hover(rect, x, y) {
      if (!rect) { goal.on = 0; return; }
      const box = container.getBoundingClientRect();
      goal.rect = [rect.left - box.left + 0.5, rect.top - box.top + 0.5, rect.width - 1, rect.height - 1];
      goal.mouse = [(x ?? rect.left + rect.width / 2) - box.left, (y ?? rect.top + rect.height / 2) - box.top];
      // The first tile is drawn where it is, not swept in from the corner.
      if (!placed || !uniforms.uOn.value) { uniforms.uRect.value = [...goal.rect]; uniforms.uMouse.value = [...goal.mouse]; placed = true; }
      goal.on = 1;
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    },
    dispose() {
      cancelAnimationFrame(raf);
      watch.disconnect();
      geometry.dispose();
      material.dispose();
      renderer.domElement.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
