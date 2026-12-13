// The Network picture (NetworkRelayDialog.tsx, NetworkSettings.tsx), in the factory's points: this
// tab (the mark) on the left, the site on the right, and a wall between them. A stream of points
// heads straight for the site, reaches the wall and falls apart (the browser blocks it). Two ways
// around it, in the agent's blue: over the wall (the browser extension makes the request) and
// under it, through this computer (the Relay app). Each way has a strength (setRoutes): one in use
// runs bright, one set up but not needed runs faint, one not set up is a dim trace. One
// THREE.Points draw call; the motion is all in the shader. A renderer of its own, made when the
// picture shows and let go when it goes. Imported only with it. Connected (setConnected), the wall
// dims to a trace and the straight stream stops trying: what reaches the site goes round, by the
// way in use. The tab is the mark as the logo draws it (its dot in the agent's blue), the site a
// turning globe, and each way has its device at its far point: a puzzle piece for the extension
// over the wall, a screen for the Relay under it.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer } from "three";
import { cssColor, markPoint, mulberry } from "./voidField";
import { NET_LAYOUT } from "./netLayout";

const NODE = 0, SITE = 1, WALL = 2, BLOCKED = 3, OVER = 4, FIELD = 5, UNDER = 6, BOX = 7, EXT = 8;

const L = NET_LAYOUT;
/** A number as a GLSL float (a bare 1 would be an int). */
const g = (n: number) => n.toFixed(4);

const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uSize;
uniform float uOver;     // the extension's way: 0 none, ~0.15 a trace, 1 in use
uniform float uUnder;    // the Relay's way
uniform float uConnected; // 0 blocked, 1 through a way: the wall dims, the straight stream stops
uniform float uR;          // the tab's and the site's radius
attribute vec4 aData;    // x, y (nodes: offsets; the wall and field: fractions), z: kind, w: seed
varying float vAlpha;
varying float vTint;
varying float vDanger;
void main() {
  float kind = aData.z, seed = aData.w;
  vec2 tab = vec2(uSize.x * ${g(L.tabX)}, uSize.y * ${g(L.midY)});
  vec2 site = vec2(uSize.x * ${g(L.siteX)}, uSize.y * ${g(L.midY)});
  float wallX = uSize.x * 0.5;
  vec2 p = aData.xy; float a = 0.75; float s = 1.6; vTint = 0.0; vDanger = 0.0;
  float t = fract(uTime * (0.16 + 0.08 * fract(seed * 7.1)) + seed);
  float ways = max(uOver, uUnder);
  if (kind < 0.5) {            // the tab: the mark, tight like the logo, breathing a little; its dot blue
    bool onDot = seed > 0.5;
    p = tab + aData.xy * (1.0 + 0.02 * sin(uTime * 1.4)); a = onDot ? 0.95 : 0.85; s = 1.7;
    vTint = onDot ? 1.0 : 0.0;
  } else if (kind < 1.5) {     // the site: a globe, its meridians turning; brighter once something reaches it
    float ang = aData.x, part = aData.y;
    vec2 q;
    if (part < 0.5) q = vec2(cos(ang), sin(ang));                                   // the rim
    else if (part < 1.5) q = vec2(cos(ang), sin(ang) * 0.16);                       // the equator
    else if (part < 2.5) q = vec2(cos(ang) * 0.82, -0.52 + sin(ang) * 0.12);        // a latitude above
    else if (part < 3.5) q = vec2(cos(ang) * 0.82, 0.52 + sin(ang) * 0.12);         // and below
    else { float turn = uTime * 0.35 + (part - 4.0) * 1.0472; q = vec2(sin(ang) * cos(turn), cos(ang)); } // three meridians
    p = site + q * uR * 0.95;
    a = (part < 0.5 ? 0.6 : 0.32) + 0.3 * max(ways, uConnected); s = part < 0.5 ? 1.7 : 1.4;
    vTint = uConnected * (0.45 + 0.2 * sin(uTime * 2.2 + seed * 3.0));
  } else if (kind < 2.5) {     // the wall, faintly red, shimmering where it is hit; a dim trace once a way is in use
    float y = mix(uSize.y * ${g(L.wallTop)}, uSize.y * ${g(L.wallBottom)}, aData.y);
    float hit = exp(-pow((y - tab.y) / 10.0, 2.0)) * (0.5 + 0.5 * sin(uTime * 9.0 + seed * 20.0)) * (1.0 - uConnected);
    p = vec2(wallX + aData.x, y); a = (0.35 + 0.45 * hit) * (1.0 - 0.7 * uConnected); s = 1.5; vDanger = (0.6 + 0.4 * hit) * (1.0 - 0.5 * uConnected);
  } else if (kind < 3.5) {     // straight at the site, stopped at the wall: it scatters and fades; gone once a way is in use
    float stopAt = (wallX - tab.x - 6.0) / (site.x - tab.x);
    p = mix(tab, site, min(t, stopAt)) + vec2(0.0, (fract(seed * 13.7) - 0.5) * 6.0);
    float past = max(0.0, t - stopAt) / (1.0 - stopAt);
    p += vec2(-past * 26.0, (fract(seed * 3.3) - 0.5) * past * 60.0);
    a = 0.7 * (1.0 - smoothstep(0.0, 0.6, past)) * smoothstep(0.0, 0.08, t) * (1.0 - 0.4 * ways) * (1.0 - uConnected);
    s = 1.5; vDanger = smoothstep(0.0, 0.2, past) * 0.7;
  } else if (kind < 4.5 || (kind > 5.5 && kind < 6.5)) {
    // A way around: over the wall (the extension) or under it, through this computer (the Relay).
    bool over = kind < 4.5;
    float w = over ? uOver : uUnder;
    // A quadratic's apex is halfway to its control point: put the control point so the peak is where the label is.
    float peak = uSize.y * (over ? ${g(L.overY)} : ${g(L.underY)});
    vec2 c = vec2(wallX, 2.0 * peak - tab.y);
    float tt = fract(t * (0.6 + 0.4 * w) + seed * 0.37);
    vec2 q = mix(mix(tab, c, tt), mix(c, site, tt), tt);
    p = q + vec2(0.0, (fract(seed * 5.9) - 0.5) * 5.0);
    a = (0.1 + 0.8 * w) * smoothstep(0.0, 0.06, tt) * (1.0 - smoothstep(0.92, 1.0, tt));
    s = 1.4 + (0.4 + 0.5 * fract(seed * 11.0)) * w; vTint = smoothstep(0.1, 0.5, w);
  } else if (kind > 7.5) {     // the extension, a puzzle piece at the top of its way
    p = vec2(wallX, uSize.y * ${g(L.overY)}) + aData.xy; a = 0.25 + 0.6 * uOver; s = 1.5; vTint = smoothstep(0.1, 0.5, uOver);
  } else if (kind > 6.5) {     // this computer, at the bottom of the Relay's way
    p = vec2(wallX, uSize.y * ${g(L.underY)}) + aData.xy; a = 0.25 + 0.6 * uUnder; s = 1.5; vTint = smoothstep(0.1, 0.5, uUnder);
  } else {                     // a still field behind
    p = aData.xy * uSize + vec2(sin(uTime * 0.3 + seed * 6.0), cos(uTime * 0.25 + seed * 4.0)) * 3.0; a = 0.12; s = 1.2;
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
  // Edges in order: reversed ones are undefined in GLSL, and draw nothing on Apple GPUs.
  gl_FragColor = vec4(mix(mix(uColor, uAccent, vTint), uDanger, vDanger), (1.0 - smoothstep(0.15, 0.5, d)) * vAlpha);
}`;

export type NetworkScene = {
  /** How strongly each way runs, 0..1 (eased to). */
  setRoutes(over: number, under: number): void;
  /** Through (the extension or the Relay is set up): the wall fades and every stream lands (eased to). */
  setConnected(on: boolean): void;
  dispose(): void;
};

export function createNetworkScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; accent: string; danger: string; over?: number; under?: number; connected?: boolean }): NetworkScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);
  let w = 0, h = 0;

  const rand = mulberry(0x0ee0);
  const data: number[] = [];
  const add = (x: number, y: number, kind: number) => data.push(x, y, kind, rand());
  const r = Math.min(container.clientWidth || 400, container.clientHeight || 160) * 0.17;
  // The mark, dense enough to read as the logo; seed over 0.5 marks the dot (drawn blue).
  for (let i = 0; i < 560; i++) { const [mx, my, dot] = markPoint(rand); data.push(mx * r * 1.1, -my * r * 1.1, NODE, dot ? 0.75 : rand() * 0.5); }
  // The globe: (angle, part) for the shader; 0 rim, 1 equator, 2 and 3 latitudes, 4..6 meridians.
  const globe = (n: number, part: number) => { for (let i = 0; i < n; i++) data.push(rand() * Math.PI * 2, part, SITE, rand()); };
  globe(150, 0); globe(50, 1); globe(36, 2); globe(36, 3); globe(44, 4); globe(44, 5); globe(44, 6);
  for (let i = 0; i < 160; i++) add((rand() - 0.5) * 3, rand(), WALL);
  for (let i = 0; i < 120; i++) add(0, 0, BLOCKED);
  for (let i = 0; i < 160; i++) add(0, 0, OVER);
  for (let i = 0; i < 160; i++) add(0, 0, UNDER);
  // This computer: a small screen's outline (22 by 14) on a short stand.
  for (let i = 0; i < 72; i++) {
    const e = rand() * 72;
    const [x, y] = e < 22 ? [e, 0] : e < 36 ? [22, e - 22] : e < 58 ? [58 - e, 14] : [0, 72 - e];
    add(x - 11, y - 11, BOX);
  }
  for (let i = 0; i < 14; i++) add((rand() - 0.5) * 10, 6, BOX);
  // The extension: a puzzle piece, a 16 square with a round knob on its top and right.
  for (let i = 0; i < 64; i++) {
    const e = rand() * 64;
    const [x, y] = e < 16 ? [e, 0] : e < 32 ? [16, e - 16] : e < 48 ? [48 - e, 16] : [0, 64 - e];
    add(x - 8, y - 6, EXT);
  }
  for (let i = 0; i < 18; i++) { const a = Math.PI * (1 + rand()); add(Math.cos(a) * 3.5, -6 + Math.sin(a) * 3.5, EXT); }
  for (let i = 0; i < 18; i++) { const a = Math.PI * (rand() - 0.5); add(8 + Math.cos(a) * 3.5, 2 + Math.sin(a) * 3.5, EXT); }
  for (let i = 0; i < 160; i++) add(rand(), rand(), FIELD);

  const geometry = new BufferGeometry();
  geometry.setAttribute("aData", new BufferAttribute(new Float32Array(data), 4));
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((data.length / 4) * 3), 3));
  const goal = { over: opts.over ?? 1, under: opts.under ?? 1, connected: opts.connected ? 1 : 0 };
  const uniforms = {
    uTime: { value: 3 }, uDpr: { value: dpr }, uSize: { value: [1, 1] as [number, number] },
    uR: { value: r }, uOver: { value: goal.over }, uUnder: { value: goal.under }, uConnected: { value: goal.connected },
    uColor: { value: cssColor(opts.fg) as Color }, uAccent: { value: cssColor(opts.accent) as Color }, uDanger: { value: cssColor(opts.danger) as Color },
  };
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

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
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    uniforms.uTime.value += dt;
    uniforms.uOver.value = MathUtils.damp(uniforms.uOver.value, goal.over, 4, dt);
    uniforms.uUnder.value = MathUtils.damp(uniforms.uUnder.value, goal.under, 4, dt);
    uniforms.uConnected.value = MathUtils.damp(uniforms.uConnected.value, goal.connected, 2.5, dt);
    draw();
    // A hidden tab: no frames until it shows again.
    raf = document.visibilityState === "visible" ? requestAnimationFrame(frame) : 0;
  };
  const onVis = () => { if (!opts.still && !raf && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", onVis);
  if (opts.still) draw(); else raf = requestAnimationFrame(frame);
  return {
    setRoutes(over, under) {
      goal.over = over; goal.under = under;
      if (opts.still) { uniforms.uOver.value = over; uniforms.uUnder.value = under; draw(); }
    },
    setConnected(on) {
      goal.connected = on ? 1 : 0;
      if (opts.still) { uniforms.uConnected.value = goal.connected; draw(); }
    },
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
