// A hover for a grid of tiles (Settings → Model's providers), in the factory's points: a short
// comet of points runs around the hovered tile's border, and a little dust twinkles where the
// pointer is. One canvas over the whole grid, one draw call; the ring glides from tile to tile,
// and the loop stops once nothing is hovered and it has faded out.
import { AdditiveBlending, BufferAttribute, BufferGeometry, MathUtils, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";
import { sceneLoop } from "./sceneLoop";

const RING = 90, DUST = 12;
/** The ring sits this far inside the tile's border, round its rounded corners. */
const INSET = 3, RADIUS = 6;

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
    // Just inside the border, round its corners; a short comet whose head goes round every 3.4 s.
    float r = ${RADIUS.toFixed(1)}, w = uRect.z - 2.0 * r, h = uRect.w - 2.0 * r, q = 1.5708 * r;
    float e = seed * 2.0 * (w + h + 2.0 * q);
    vec2 o = uRect.xy + r;
    // Top, corner, right, corner, bottom, corner, left, corner: e walks along, each piece's start subtracted.
    float c1 = w, c2 = c1 + q, c3 = c2 + h, c4 = c3 + q, c5 = c4 + w, c6 = c5 + q, c7 = c6 + h;
    if (e < c1) p = o + vec2(e, -r);
    else if (e < c2) { float t = (e - c1) / r - 1.5708; p = o + vec2(w, 0.0) + r * vec2(cos(t), sin(t)); }
    else if (e < c3) p = o + vec2(w + r, e - c2);
    else if (e < c4) { float t = (e - c3) / r; p = o + vec2(w, h) + r * vec2(cos(t), sin(t)); }
    else if (e < c5) p = o + vec2(w - (e - c4), h + r);
    else if (e < c6) { float t = (e - c5) / r + 1.5708; p = o + vec2(0.0, h) + r * vec2(cos(t), sin(t)); }
    else if (e < c7) p = o + vec2(-r, h - (e - c6));
    else { float t = (e - c7) / r + 3.1416; p = o + r * vec2(cos(t), sin(t)); }
    float d = fract(fract(uTime / 3.4) - seed);   // how far behind the head
    float tail = pow(max(0.0, 1.0 - d * 3.0), 2.0);  // only the last third of the ring shows
    a = tail * 0.5;
    s = 1.0 + 0.8 * tail;
  } else {
    // A little dust about the pointer, each mote rising and fading on its own clock.
    float k = fract(uTime * (0.35 + fract(seed * 7.0) * 0.4) + seed);
    float ang = seed * 6.2831 * 3.0;
    p = uMouse + vec2(cos(ang), sin(ang)) * (4.0 + 12.0 * fract(seed * 13.0)) + vec2(0.0, -8.0 * k);
    a = sin(k * 3.1416) * 0.22;
    s = 1.0 + 0.5 * fract(seed * 5.0);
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
  let placed = false;
  // Up to 60 frames a second while something is hovered or still fading, then nothing (sceneLoop).
  const loop = sceneLoop(container, (dt) => {
    dt = Math.min(0.05, dt);
    uniforms.uTime.value += dt;
    uniforms.uOn.value = MathUtils.damp(uniforms.uOn.value, goal.on, goal.on ? 10 : 6, dt);
    const r = uniforms.uRect.value, m = uniforms.uMouse.value;
    for (let k = 0; k < 4; k++) r[k] = MathUtils.damp(r[k]!, goal.rect[k]!, 14, dt);
    for (let k = 0; k < 2; k++) m[k] = MathUtils.damp(m[k]!, goal.mouse[k]!, 18, dt);
    if (!goal.on && uniforms.uOn.value <= 0.01) uniforms.uOn.value = 0;
    renderer.render(scene, camera);
  }, { fps: 60, more: () => goal.on > 0 || uniforms.uOn.value > 0 });

  return {
    hover(rect, x, y) {
      if (!rect) { goal.on = 0; return; }
      const box = container.getBoundingClientRect();
      // In place: this runs on every pointer move over the grid.
      const g = goal.rect, m = goal.mouse;
      g[0] = rect.left - box.left + INSET; g[1] = rect.top - box.top + INSET; g[2] = rect.width - 2 * INSET; g[3] = rect.height - 2 * INSET;
      m[0] = (x ?? rect.left + rect.width / 2) - box.left; m[1] = (y ?? rect.top + rect.height / 2) - box.top;
      // The first tile is drawn where it is, not swept in from the corner.
      if (!placed || !uniforms.uOn.value) { uniforms.uRect.value.splice(0, 4, ...g); uniforms.uMouse.value.splice(0, 2, ...m); placed = true; }
      goal.on = 1;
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
