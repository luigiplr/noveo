// The error pages' picture (ErrorScene.tsx): the status code and the Noveo mark drawn in
// points, the house style of the factory's scenes (warningScene.ts, voidField.ts).
//
//   calm   (4xx) points drift in from across the picture and gather into the code
//   broken (5xx) the code starts torn into horizontal slices, flickering, with some points in
//                the error colour; it settles in about two seconds, then glitches briefly now
//                and then
//
// One THREE.Points draw call with all the motion in the shader, and a renderer of its own,
// made on mount and let go on unmount. Its canvas lies over the whole page, so the one context
// draws two places: the code in its box, and the mark gathering into the header's logo slot.
// Points stay inside those two boxes, so nothing moves behind the words. The shape comes from drawing the code (in Geist, the
// page's font) and the mark's SVG path on a 2D canvas and sampling its pixels, so the digits
// match the type and no glyph outlines ship. Imported lazily, only by ErrorScene.tsx.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";

export type ErrorSceneOptions = {
  code: string;
  mood: "calm" | "broken";
  /** Reduced motion: draw the settled picture once and stop. */
  still: boolean;
  dark: boolean;
  /** CSS colours (oklch is fine): the digits and the arch, and the mark's dot. */
  ink: string;
  accent: string;
  /** Where the code and the mark go, read each frame (they follow layout and scrolling). */
  box: HTMLElement;
  logo: HTMLElement | null;
  /** Called if the WebGL context is lost, so the page can show the plain digits instead. */
  onLost?: () => void;
};

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform float uMode;    // 0 calm, 1 broken
uniform float uAspect;  // the code's width over its height
uniform float uMarkAspect;
uniform vec4 uBox;      // the code's box and the logo slot: x, y, width, height in CSS px of the page
uniform vec4 uLogo;
attribute vec4 aShape;  // x, y: target in units of its shape's height (0,0 its centre); z: 0 field, 1 code, 2 code accent, 3 arch, 4 dot; w: seed
attribute vec2 aFrom;   // a random spot, as fractions of the picture
varying float vAlpha;
varying float vTint;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  float seed = aShape.w;
  bool mark = aShape.z > 2.5;
  vec4 r = mark ? uLogo : uBox;
  float aspect = mark ? uMarkAspect : uAspect;
  vec2 c = r.xy + r.zw * 0.5;
  // The code fits its box; the mark fills its slot's height and comes from just around it.
  float k = mark ? r.w : min(r.z * 0.92 / aspect, r.w * 0.8);
  vec2 from = mark ? c + (aFrom - 0.5) * r.zw * 1.4 : r.xy + aFrom * r.zw;
  vec2 drift = vec2(sin(uTime * 0.7 + seed * 40.0), cos(uTime * 0.6 + seed * 31.0)) * (mark ? 0.15 : 1.0);
  float size = mark ? 0.85 : clamp(k / 110.0, 1.0, 2.0);

  if (aShape.z < 0.5) {
    // The faint field around the code.
    vec2 p = from + drift * 4.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = 1.1 * size * uDpr;
    float flick = uMode > 0.5 ? step(0.25, hash(vec2(seed, floor(uTime * 9.0)))) : 1.0;
    vAlpha = (0.07 + 0.05 * sin(uTime * 0.9 + seed * 50.0)) * flick;
    vTint = 0.0;
    return;
  }

  vec2 to = c + aShape.xy * k + drift * 0.6;
  vec2 p;
  float alpha;
  float tint = (aShape.z > 1.5 && aShape.z < 2.5) || aShape.z > 3.5 ? 1.0 : 0.0;

  if (uMode < 0.5) {
    // Gather: each point a little after the last, eased, curving in as it comes.
    float g = clamp((uTime - 0.1 - fract(seed * 7.3) * 0.9) / 1.3, 0.0, 1.0);
    g = g * g * (3.0 - 2.0 * g);
    vec2 d = to - from;
    p = mix(from, to, g) + vec2(-d.y, d.x) * 0.18 * sin(g * 3.14159);
    // A soft band of light across the code every few seconds.
    float band = exp(-pow((aShape.x / aspect - (fract(uTime * 0.16) * 3.0 - 1.5)) / 0.12, 2.0));
    alpha = mix(0.08, 0.72 + 0.25 * band, g);
  } else {
    // Torn: slices of the code pushed sideways, jumping a few times a second, easing to rest.
    float s = clamp((uTime - 0.35 - fract(seed * 5.1) * 0.5) / 2.0, 0.0, 1.0);
    s = s * s * (3.0 - 2.0 * s);
    float row = floor((aShape.y + 0.5) * 9.0);
    float tick = floor(uTime * 14.0);
    // After it settles, a short glitch every seven seconds, smaller than the first.
    float burst = step(4.0, uTime) * step(fract(uTime / 7.0), 0.03);
    float tear = (hash(vec2(row, tick)) - 0.5) * ((1.0 - s) * 0.6 + burst * 0.08) * k;
    vec2 scatter = (aFrom - 0.5) * r.zw * (mark ? 0.8 : 0.5) * (1.0 - s) * (1.0 - s);
    p = to + scatter + vec2(tear, 0.0);
    float on = step(0.35, hash(vec2(seed * 91.0, tick)));
    alpha = mix(0.72, 0.85 * on, max(1.0 - s, burst));
    tint = max(tint, max(1.0 - s, burst) * step(0.72, fract(seed * 13.1)));
  }

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = (tint > 0.5 ? 1.9 : 1.6) * size * uDpr;
  vAlpha = alpha;
  vTint = tint;
}`;

const FRAG = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uAccent;
uniform float uGlow;
varying float vAlpha;
varying float vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(uInk, uAccent, vTint), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha * uGlow);
}`;

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A CSS colour (oklch included) as a three.js Color, read back through a canvas. */
function cssColor(css: string): Color {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return new Color().setRGB(r / 255, g / 255, b / 255, "srgb");
}

export const SCENE_FONT = `600 200px "Geist Variable", ui-sans-serif, system-ui, sans-serif`;
const MARK_ARCH = new Path2D("M14 52V30a14 14 0 0 1 28 0v22");

/** Pixels of what `paint` draws on a W×H canvas, as indices. */
function inked(c: CanvasRenderingContext2D, W: number, H: number, paint: () => void) {
  c.canvas.width = W; c.canvas.height = H;
  c.clearRect(0, 0, W, H);
  c.save();
  paint();
  c.restore();
  const data = c.getImageData(0, 0, W, H).data;
  const hits: number[] = [];
  for (let i = 3, p = 0; i < data.length; i += 4, p++) if (data[i] > 140) hits.push(p);
  return hits;
}

/** `n` of the hits as [x, y, kind, seed], in units of H around the canvas's centre. */
function pick(out: number[], hits: number[], W: number, H: number, n: number, kind: number, rand: () => number) {
  if (!hits.length) return;
  for (let i = 0; i < n; i++) {
    const p = hits[(rand() * hits.length) | 0];
    const x = (p % W) + rand(), y = Math.floor(p / W) + rand();
    out.push((x - W / 2) / H, (y - H / 2) / H, kind, rand());
  }
}

/**
 * The code, then the mark, as points: [x, y, kind, seed] each, x and y in units of its own
 * shape's height around its centre. Drawn on a canvas and sampled.
 */
function sampleShape(code: string, rand: () => number) {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  c.font = SCENE_FONT;
  const m = c.measureText(code);
  const cap = m.actualBoundingBoxAscent;
  const pad = 12;
  const W = Math.ceil(pad * 2 + m.actualBoundingBoxLeft + m.actualBoundingBoxRight), H = Math.ceil(pad * 2 + cap);
  const out: number[] = [];
  const digits = inked(c, W, H, () => { c.fillStyle = "#000"; c.font = SCENE_FONT; c.fillText(code, pad + m.actualBoundingBoxLeft, pad + cap); });
  // About one point per 13 sampled pixels of ink, so density holds for any code; a few in the
  // accent, which only the 5xx shows (while it's torn).
  pick(out, digits, W, H, Math.min(4200, Math.max(1800, Math.round(digits.length / 13))), 1, rand);
  for (let i = 0; i < 240; i++) out.push(0, 0, 0, rand());

  // The mark's strokes span x 11..58 and y 10..55 of its 64-unit box (with the stroke's width).
  const s = 4, MW = 47 * s, MH = 45 * s;
  const at = () => { c.scale(s, s); c.translate(-11, -10); };
  const arch = inked(c, MW, MH, () => { at(); c.lineWidth = 6.5; c.lineCap = "round"; c.strokeStyle = "#000"; c.stroke(MARK_ARCH); });
  const dot = inked(c, MW, MH, () => { at(); c.beginPath(); c.arc(52, 16, 5.5, 0, Math.PI * 2); c.fillStyle = "#000"; c.fill(); });
  pick(out, arch, MW, MH, 230, 3, rand);
  pick(out, dot, MW, MH, 45, 4, rand);
  return { shape: new Float32Array(out), aspect: W / H, markAspect: MW / MH };
}

export function createErrorScene(container: HTMLElement, opts: ErrorSceneOptions) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block;pointer-events:none";
  container.appendChild(canvas);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(opts.mood === "calm" ? 0x404 : 0x500);
  const { shape, aspect, markAspect } = sampleShape(opts.code, rand);
  const n = shape.length / 4;
  const from = new Float32Array(n * 2);
  for (let i = 0; i < from.length; i++) from[i] = rand();

  const geometry = new BufferGeometry();
  geometry.setAttribute("aShape", new BufferAttribute(shape, 4));
  geometry.setAttribute("aFrom", new BufferAttribute(from, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  const uniforms = {
    // Thirty seconds in, everything has settled and no glitch is showing.
    uTime: { value: opts.still ? 30 : 0 },
    uDpr: { value: dpr },
    uMode: { value: opts.mood === "broken" ? 1 : 0 },
    uAspect: { value: aspect },
    uMarkAspect: { value: markAspect },
    uBox: { value: [0, 0, 1, 1] as [number, number, number, number] },
    // Off screen until there's a slot for it.
    uLogo: { value: [-100, -100, 1, 1] as [number, number, number, number] },
    uInk: { value: cssColor(opts.ink) },
    uAccent: { value: cssColor(opts.accent) },
    // Additive on dark glows where points overlap; tone it down so the digits don't blow out.
    uGlow: { value: opts.dark ? 0.8 : 1 },
  };
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false,
    blending: opts.dark ? AdditiveBlending : NormalBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  let w = 0, h = 0;
  const place = (el: HTMLElement, into: [number, number, number, number]) => {
    const b = el.getBoundingClientRect();
    into[0] = b.left; into[1] = b.top; into[2] = b.width || 1; into[3] = b.height || 1;
  };
  const draw = () => {
    if (!w || !h) return;
    place(opts.box, uniforms.uBox.value);
    if (opts.logo) place(opts.logo, uniforms.uLogo.value);
    renderer.render(scene, camera);
  };
  const resize = () => {
    const nw = window.innerWidth, nh = window.innerHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    draw();
  };
  resize();
  // The still frame follows layout too: a resize or a scroll moves the boxes.
  const watch = new ResizeObserver(() => { resize(); draw(); });
  watch.observe(document.documentElement);
  const onScroll = () => { if (!raf) draw(); };
  window.addEventListener("scroll", onScroll, { passive: true });

  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    uniforms.uTime.value += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    draw();
    raf = document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
  };
  const onVis = () => {
    if (opts.still || raf || document.visibilityState !== "visible") return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; opts.onLost?.(); };
  canvas.addEventListener("webglcontextlost", onLost);
  document.addEventListener("visibilitychange", onVis);
  if (!opts.still) raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      watch.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("webglcontextlost", onLost);
      geometry.dispose();
      material.dispose();
      canvas.remove();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
