// The low-memory dialog's picture (MemoryDialog.tsx), in the factory's points: a stick of RAM.
// The board's outline (rounded corners, the latch cut-outs, the connector's notch), gold contacts
// along its edge, traces from each chip down to them with data running along, and the chips as
// small dot matrices whose lit dots are the memory in use. It gathers from a scatter with four
// chips nearly full, flickering and warm, and two spaces empty. Then the two missing chips drop
// into their spaces with a warm flash, the use spreads over all six in a ripple, and the warmth
// cools. One THREE.Points draw call, the motion in the shader; every place is laid out here, in
// px of a 420 × 144 picture, and scaled to the real one. With reduced motion: the end, still.
// A renderer of its own, made when the dialog opens and let go when it closes.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { sceneLoop } from "./sceneLoop";
import { cssColor, mulberry } from "./voidField";

/** When the missing chips start to drop in, in seconds. */
const OPEN_AT = 2.3;
/** Chips on the board from the start; the rest arrive. */
const BEFORE = 4;
const CHIPS = 6;
const f = (n: number) => n.toFixed(3);

// The kinds of point (aPart.x).
const FIELD = 0, BOARD = 1, PIN = 2, CHIP_EDGE = 3, CHIP_DOT = 4, SPACE = 5, TRACE = 6;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
attribute vec4 aPart;  // kind, chip (-1 none), a value of the kind's (a trace's place along it; a dot's column), seed
attribute vec2 aPos;   // where it goes, in px of the 420 × 144 layout, (0, 0) the centre
attribute vec2 aFrom;  // where it starts, as fractions of the picture
varying float vAlpha;
varying float vWarm;

float hash(vec2 v) { return fract(sin(dot(v, vec2(12.9898, 78.233))) * 43758.5453); }

/** Whether a dot is lit, of a share p; dots change now and then. */
float lit(vec2 id, float p, float t) {
  float h = hash(id);
  float e = t * 0.35 + h * 9.0;
  float a = step(hash(id + floor(e) * 17.0), p);
  float b = step(hash(id + (floor(e) + 1.0) * 17.0), p);
  return mix(a, b, smoothstep(0.75, 1.0, fract(e)));
}

void main() {
  float kind = aPart.x, chip = aPart.y, seed = aPart.w, t = uTime;
  float s = min(uSize.x / 420.0, uSize.y / 144.0);
  vec2 c = uSize * 0.5;
  if (kind < 0.5) {
    vec2 p = aFrom * uSize + vec2(sin(t * 0.7 + seed * 40.0), cos(t * 0.6 + seed * 31.0)) * 6.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = 1.2 * uDpr;
    vAlpha = 0.07 + 0.05 * sin(t * 0.9 + seed * 50.0);
    vWarm = step(0.85, fract(seed * 13.1));
    return;
  }
  // A chip that arrives: when it starts to drop, and how far it is.
  float late = chip >= ${f(BEFORE)} ? ${f(OPEN_AT)} + (chip - ${f(BEFORE)}) * 0.22 : -1.0;
  float arrive = late < 0.0 ? 1.0 : smoothstep(late, late + 0.55, t);
  float flash = late < 0.0 ? 0.0 : step(late, t) * (1.0 - smoothstep(late + 0.3, late + 1.6, t));
  // The use spreads over every chip in a ripple from the left; until then it is packed.
  float spread = smoothstep(0.0, 0.8, t - ${f(OPEN_AT + 0.8)} - (chip + 1.0) * 0.08);
  float tight = (1.0 - spread) * smoothstep(0.9, 1.6, t);
  vec2 to = aPos;
  float alpha = 0.0, size = 1.5, warm = 0.0;

  if (kind < 1.5) {
    alpha = 0.7; size = 1.6;
  } else if (kind < 2.5) {
    // Gold.
    alpha = 0.75; size = 1.6; warm = 1.0;
  } else if (kind < 4.5) {
    to.y -= (1.0 - arrive) * 34.0;
    if (kind < 3.5) {
      alpha = 0.55 * arrive; size = 1.5;
      warm = flash;
    } else {
      float on = lit(vec2(chip * 13.0 + aPart.z, floor(seed * 64.0)), mix(0.93, 0.55, spread), t);
      alpha = mix(0.12, 0.9, on) * arrive;
      size = mix(1.4, 2.0, on);
      warm = clamp(on * tight * (0.55 + 0.35 * sin(t * 5.0 + chip * 2.1 + aPart.z)) + flash, 0.0, 1.0);
    }
  } else if (kind < 5.5) {
    // The empty space a chip will fill, dashed; it fades as the chip lands.
    alpha = 0.22 * (1.0 - arrive); size = 1.3;
  } else {
    // Traces, with data running down them while their chip is there.
    float along = aPart.z;
    float pulse = exp(-pow((along - fract(t * (tight > 0.01 ? 1.4 : 0.7) + chip * 0.37 + seed * 0.2)) / 0.09, 2.0));
    alpha = (0.12 + 0.6 * pulse) * arrive; size = mix(1.1, 1.8, pulse);
    warm = pulse * tight;
  }

  float g = clamp((t - 0.1 - fract(seed * 7.3) * 0.6) / 0.9, 0.0, 1.0);
  g = g * g * (3.0 - 2.0 * g);
  vec2 p = mix(aFrom * uSize, c + to * s, g);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  gl_PointSize = size * uDpr;
  vAlpha = mix(0.08, alpha, g);
  vWarm = warm;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uWarn;
varying float vAlpha;
varying float vWarm;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(uColor, uWarn, vWarm), (1.0 - smoothstep(0.2, 0.5, d)) * vAlpha);
}`;

type P = [number, number];

/** Evenly spaced points along a polyline, `gap` px apart, with a little spread across it. */
function along(pts: P[], gap: number, rand: () => number, spread: number, put: (x: number, y: number) => void) {
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d < len; d += gap) {
      const k = d / len;
      put(a[0] + (b[0] - a[0]) * k + (rand() - 0.5) * spread, a[1] + (b[1] - a[1]) * k + (rand() - 0.5) * spread);
    }
  }
}

/** A quarter circle from angle a0 to a1 (radians) around (cx, cy). */
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 5): P[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });

export function createMemoryScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; warn: string }) {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const rand = mulberry(0x6d3e);
  const part: number[] = [], pos: number[] = [];
  const add = (kind: number, chip: number, v: number, x: number, y: number) => { part.push(kind, chip, v, rand()); pos.push(x, y); };

  // The board: 330 × 88, y down, corners rounded, a latch cut-out in each side, the notch in its edge.
  const L = -165, R = 165, T = -44, B = 44, r = 4, notch = -30;
  const board: P[] = [
    ...arc(L + r, T + r, r, Math.PI, Math.PI * 1.5),
    ...arc(R - r, T + r, r, Math.PI * 1.5, Math.PI * 2),
    [R, 4], ...arc(R, 11, 6, -Math.PI / 2, -Math.PI * 1.5, 6), [R, 18],
    ...arc(R - r, B - r, r, 0, Math.PI / 2),
    [notch + 4, B], [notch + 4, B - 9], [notch - 4, B - 9], [notch - 4, B],
    ...arc(L + r, B - r, r, Math.PI / 2, Math.PI),
    [L, 18], ...arc(L, 11, 6, Math.PI / 2, -Math.PI / 2, 6), [L, 4],
    [L, T + r],
  ];
  along(board, 1.6, rand, 0.7, (x, y) => add(BOARD, -1, 0, x, y));

  // The gold contacts along the edge.
  for (let x = L + 7; x < R - 5; x += 4.4) {
    if (Math.abs(x - notch) < 7) continue;
    for (let y = B - 11; y <= B - 3; y += 2.2) add(PIN, -1, 0, x + (rand() - 0.5) * 0.4, y);
  }

  // The chips, their spaces and their traces.
  const cw = 40, ch = 26, cy = -12;
  for (let i = 0; i < CHIPS; i++) {
    const cx = -135 + i * 54;
    const box: P[] = [[cx - cw / 2, cy - ch / 2], [cx + cw / 2, cy - ch / 2], [cx + cw / 2, cy + ch / 2], [cx - cw / 2, cy + ch / 2], [cx - cw / 2, cy - ch / 2]];
    along(box, 1.8, rand, 0.5, (x, y) => add(CHIP_EDGE, i, 0, x, y));
    for (let col = 0; col < 7; col++)
      for (let row = 0; row < 4; row++) add(CHIP_DOT, i, col, cx - 15 + col * 5, cy - 7.5 + row * 5);
    if (i >= BEFORE) {
      let k = 0;
      along(box, 1.8, rand, 0.4, (x, y) => { if (k++ % 4 < 2) add(SPACE, i, 0, x, y); });
    }
    for (const dx of [-12, 0, 12]) {
      const y0 = cy + ch / 2 + 3, y1 = B - 13;
      for (let y = y0; y <= y1; y += 2.6) add(TRACE, i, (y - y0) / (y1 - y0), cx + dx, y);
    }
  }
  for (let i = 0; i < 160; i++) add(FIELD, -1, 0, 0, 0);

  const n = pos.length / 2;
  const from = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) from.set([rand(), rand()], i * 2);
  const geometry = new BufferGeometry();
  geometry.setAttribute("aPart", new BufferAttribute(new Float32Array(part), 4));
  geometry.setAttribute("aPos", new BufferAttribute(new Float32Array(pos), 2));
  geometry.setAttribute("aFrom", new BufferAttribute(from, 2));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(n * 3), 3));
  const uniforms = {
    uTime: { value: opts.still ? 30 : 0 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uColor: { value: cssColor(opts.fg) }, uWarn: { value: cssColor(opts.warn) },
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
    draw();
  };
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  const loop = sceneLoop(container, (dt) => { uniforms.uTime.value += dt; draw(); }, { still: opts.still });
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
