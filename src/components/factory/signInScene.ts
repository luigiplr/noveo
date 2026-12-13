// A copy-code sign-in, as it goes, in the factory's points (PasteSignInDialog's open and paste
// steps): Noveo's window on the left with its input box, the provider's on the right. A spark
// leaves Noveo and arcs over to open the provider's window, which lights up; a code types out in
// it, in the agent's blue; the code flies back along a lower arc into Noveo's input box, which
// fills and glows. Then it rests and goes again. One THREE.Points draw call, the whole loop in the
// shader; a renderer of its own, made when the picture shows and let go when it goes.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, mulberry } from "./voidField";

const WIN_L = 0, WIN_R = 1, INPUT = 2, CODE_R = 3, CODE_L = 4, OUT = 5, BACK = 6, FIELD = 7;
/** Seconds in one loop, and the code's length. */
const LOOP = 7, CODE = 6;

// The two windows and the input, as fractions of the picture (x, y, width, height).
const LEFT = [0.07, 0.16, 0.33, 0.68], RIGHT = [0.6, 0.16, 0.33, 0.68], BOX = [0.11, 0.58, 0.25, 0.16];
const g = (n: number) => n.toFixed(4);

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aData;   // x, y (fractions of the picture), z: kind, w: seed (for streams: order)
varying float vAlpha;
varying float vTint;
float win(float a, float b, float t) { return smoothstep(a, a + 0.04, t) * (1.0 - smoothstep(b, b + 0.06, t)); }
void main() {
  float kind = aData.z, seed = aData.w;
  float t = fract(uTime / ${g(LOOP)});              // where in the loop, 0..1
  vec2 p = aData.xy * uSize; float a = 0.6; float s = 1.5; vTint = 0.0;
  vec2 button = vec2(${g(LEFT[0] + LEFT[2] * 0.78)}, ${g(LEFT[1] + LEFT[3] * 0.22)}) * uSize;
  vec2 lit = vec2(${g(RIGHT[0] + RIGHT[2] * 0.5)}, ${g(RIGHT[1] + RIGHT[3] * 0.45)}) * uSize;
  vec2 box = vec2(${g(BOX[0] + BOX[2] * 0.5)}, ${g(BOX[1] + BOX[3] * 0.5)}) * uSize;
  if (kind < 0.5) {                 // Noveo's window: always there
    a = 0.7;
  } else if (kind < 1.5) {          // the provider's: faint until the spark opens it, then lit
    float open = smoothstep(0.14, 0.22, t) * (1.0 - smoothstep(0.9, 0.98, t));
    a = 0.18 + 0.52 * open; vTint = 0.25 * open * win(0.14, 0.3, t);
  } else if (kind < 2.5) {          // the input box: glows once the code is in
    float done = smoothstep(0.66, 0.72, t) * (1.0 - smoothstep(0.9, 0.98, t));
    a = 0.4 + 0.45 * done; vTint = done; s = 1.5 + 0.3 * done;
  } else if (kind < 3.5) {          // the code in the provider's window, typed out a bar at a time
    float k = floor(seed * ${g(CODE)});
    float shown = smoothstep(0.26 + k * 0.025, 0.28 + k * 0.025, t) * (1.0 - smoothstep(0.5, 0.56, t));
    a = 0.9 * shown; vTint = 1.0; s = 1.8;
  } else if (kind < 4.5) {          // the code in the input, once it has arrived
    float k = floor(seed * ${g(CODE)});
    float shown = smoothstep(0.62 + k * 0.008, 0.64 + k * 0.008, t) * (1.0 - smoothstep(0.9, 0.98, t));
    a = 0.9 * shown; vTint = 1.0; s = 1.8;
  } else if (kind < 5.5) {          // the spark: Noveo opens the provider, over the top
    float u = clamp((t - 0.02 - seed * 0.05) / 0.14, 0.0, 1.0);
    vec2 c = vec2((button.x + lit.x) * 0.5, uSize.y * 0.02);
    p = mix(mix(button, c, u), mix(c, lit, u), u);
    a = 0.85 * step(0.001, u) * (1.0 - step(0.999, u)); vTint = 1.0; s = 1.6 + seed;
  } else if (kind < 6.5) {          // the code coming back, under, into the input
    float u = clamp((t - 0.5 - seed * 0.08) / 0.13, 0.0, 1.0);
    vec2 c = vec2((box.x + lit.x) * 0.5, uSize.y * 1.02);
    p = mix(mix(lit, c, u), mix(c, box, u), u) + vec2(0.0, (fract(seed * 13.0) - 0.5) * 6.0);
    a = 0.85 * step(0.001, u) * (1.0 - step(0.999, u)); vTint = 1.0; s = 1.7;
  } else {                          // a still field behind
    p += vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + seed * 4.0)) * 3.0; a = 0.1; s = 1.2;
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

// The picture is about three times as wide as it is tall: spacing is measured in its height, so
// lines keep an even weight across and down.
const ASPECT = 3;
/** Evenly spaced points along a segment, one per `step` of the picture's height, barely jittered. */
function line(add: (x: number, y: number) => void, x0: number, y0: number, x1: number, y1: number, step: number, rand: () => number) {
  const n = Math.max(2, Math.round(Math.hypot((x1 - x0) * ASPECT, y1 - y0) / step));
  for (let i = 0; i <= n; i++) {
    const u = Math.min(1, Math.max(0, (i + (rand() - 0.5) * 0.35) / n));
    add(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u);
  }
}
function rect(add: (x: number, y: number) => void, [x, y, w, h]: number[], step: number, rand: () => number) {
  line(add, x, y, x + w, y, step, rand); line(add, x + w, y, x + w, y + h, step, rand);
  line(add, x + w, y + h, x, y + h, step, rand); line(add, x, y + h, x, y, step, rand);
}
/** A filled dot of points, `r` in the picture's height. */
function dot(add: (x: number, y: number) => void, cx: number, cy: number, r: number, n: number, rand: () => number) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
    add(cx + (Math.cos(a) * d) / ASPECT, cy + Math.sin(a) * d);
  }
}
/** A browser window: its frame, a title bar with three dots and an address pill, and `lines` of faint content (y and width, as fractions of the window). */
function windowAt(add: (x: number, y: number) => void, [x, y, w, h]: number[], lines: Array<[number, number]>, rand: () => number) {
  const STEP = 0.0085;
  rect(add, [x, y, w, h], STEP, rand);
  line(add, x, y + h * 0.17, x + w, y + h * 0.17, STEP, rand);
  for (let i = 0; i < 3; i++) dot(add, x + w * 0.05 + i * w * 0.045, y + h * 0.085, 0.017, 9, rand);
  rect(add, [x + w * 0.28, y + h * 0.05, w * 0.5, h * 0.07], STEP * 1.6, rand);
  for (const [ly, lw] of lines) line(add, x + w * 0.1, y + h * ly, x + w * (0.1 + lw), y + h * ly, STEP * 1.7, rand);
}

export function createSignInScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x5157);
  const data: number[] = [];
  const add = (kind: number) => (x: number, y: number) => data.push(x, y, kind, rand());
  // Noveo's window: a couple of lines of chat over its input; the provider's: a page of text under the code.
  windowAt(add(WIN_L), LEFT, [[0.3, 0.55], [0.4, 0.4]], rand);
  windowAt(add(WIN_R), RIGHT, [[0.74, 0.7], [0.84, 0.5]], rand);
  rect(add(INPUT), BOX, 0.0085, rand);
  // The code: CODE short bars, each a small filled block of points; seed says which bar a point belongs to.
  const bars = (kind: number, [x, y, w, h]: number[]) => {
    const bw = w * 0.8 / (CODE * 1.25), bh = h * 0.16;
    for (let k = 0; k < CODE; k++) {
      const bx = x + w * 0.1 + k * bw * 1.25, by = y + h * 0.5 - bh / 2;
      for (const fy of [0, 0.5, 1]) for (let i = 0, n = Math.round((bw * ASPECT) / 0.007); i <= n; i++) {
        data.push(bx + (bw * (i + (rand() - 0.5) * 0.3)) / n, by + bh * fy, kind, (k + 0.5) / CODE);
      }
    }
  };
  bars(CODE_R, [RIGHT[0], RIGHT[1] + RIGHT[3] * 0.25, RIGHT[2], RIGHT[3] * 0.4]);
  bars(CODE_L, BOX);
  for (let i = 0; i < 40; i++) data.push(0, 0, OUT, rand());
  for (let i = 0; i < 70; i++) data.push(0, 0, BACK, rand());
  // A faint field behind glows on dark; on light it reads as dust.
  if (opts.dark) for (let i = 0; i < 120; i++) add(FIELD)(rand(), rand());

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    // A still picture shows the moment the code is in the input.
    uTime: { value: opts.still ? LOOP * 0.8 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    // On light, the tokens' exact colours (the shader writes them to the canvas as they are).
    uColor: { value: cssColor(opts.fg, !opts.dark) as Color }, uAccent: { value: cssColor(opts.accent, !opts.dark) as Color },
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

  let raf = 0, last = performance.now();
  const frame = (now: number) => {
    uniforms.uTime.value += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    draw();
    raf = document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
  };
  const onVis = () => { if (!opts.still && !raf && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", onVis);
  if (opts.still) draw(); else raf = requestAnimationFrame(frame);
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
