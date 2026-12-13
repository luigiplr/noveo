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
    a = 0.55;
  } else if (kind < 1.5) {          // the provider's: faint until the spark opens it, then lit
    float open = smoothstep(0.14, 0.22, t) * (1.0 - smoothstep(0.9, 0.98, t));
    a = 0.12 + 0.55 * open; vTint = 0.25 * open * win(0.14, 0.3, t);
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
  gl_FragColor = vec4(mix(uColor, uAccent, vTint), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha);
}`;

/** Points along a rectangle's edge, and a title bar under its top edge for a window. */
function outline(add: (x: number, y: number) => void, [x, y, w, h]: number[], n: number, rand: () => number, bar: boolean) {
  for (let i = 0; i < n; i++) {
    const e = rand() * 2 * (w + h);
    const [px, py] = e < w ? [x + e, y] : e < w + h ? [x + w, y + e - w] : e < 2 * w + h ? [x + w - (e - w - h), y + h] : [x, y + h - (e - 2 * w - h)];
    add(px, py);
  }
  if (bar) for (let i = 0; i < n / 5; i++) add(x + rand() * w, y + h * 0.14);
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
  outline(add(WIN_L), LEFT, 220, rand, true);
  outline(add(WIN_R), RIGHT, 220, rand, true);
  outline(add(INPUT), BOX, 90, rand, false);
  // The code: CODE short bars, one row, in each window; seed says which bar a point belongs to.
  const bars = (kind: number, [x, y, w, h]: number[]) => {
    for (let i = 0; i < CODE * 14; i++) {
      const k = i % CODE, bw = w / (CODE + 1.5);
      data.push(x + w * 0.1 + k * bw * 1.2 + rand() * bw * 0.85, y + h * 0.5 + (rand() - 0.5) * h * 0.18, kind, (k + 0.5) / CODE);
    }
  };
  bars(CODE_R, [RIGHT[0], RIGHT[1] + RIGHT[3] * 0.25, RIGHT[2], RIGHT[3] * 0.4]);
  bars(CODE_L, BOX);
  for (let i = 0; i < 40; i++) data.push(0, 0, OUT, rand());
  for (let i = 0; i < 70; i++) data.push(0, 0, BACK, rand());
  for (let i = 0; i < 120; i++) add(FIELD)(rand(), rand());

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const uniforms = {
    // A still picture shows the moment the code is in the input.
    uTime: { value: opts.still ? LOOP * 0.8 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg) as Color }, uAccent: { value: cssColor(opts.accent) as Color },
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
