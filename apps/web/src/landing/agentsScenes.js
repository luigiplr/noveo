// noveo.dev/agents' pictures (AgentsPage.tsx), in the platform pages' style and drawn the same
// way, by sceneRunner.js (in a Worker where the browser can, sceneMount.ts). Its sky (bRidge,
// bStars) is the platform pages' own (platformScenes.js); these are its own:
//   aRoute     the way a request goes, in 3D points: your agent's mark (OpenAI's, Claude's,
//              Cursor's, one at a time) sends a stream down into Noveo Relay's ring, on into the
//              tab, where the app gathers point by point; the answer comes back up in warm light.
//              Labels beside each stop are the page's own text, placed where the scene says.
//   aTogether  two browsers in a shared session: the same app in both, each person's pointer a
//              comet in their colour shown in both windows, an edit lighting up in both at once,
//              and the session's stream arcing between them.
// Both lean with the pointer and turn a little; with reduced motion they hold one frame.
import * as THREE from "three";
import { ACCENT, INK, mulberry, platformKit, sampleMark, sampleShape } from "./platformScenes.js";

const WARM = new THREE.Color("#f2c48d");
const CLAUDE = new THREE.Color("#d97757");
const ROSE = new THREE.Color("#fca5a5");

const FRAG = `
  uniform vec3 uInk, uAccent, uWarm, uBrand;
  varying float vAlpha, vTint, vWarm, vBrand, vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = 1.0 - smoothstep(0.15, 0.5, d);
    float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.35 * vGlow;
    vec3 c = mix(mix(mix(uInk, uAccent, vTint), uWarm, vWarm), uBrand, vBrand);
    gl_FragColor = vec4(mix(c, vec3(1.0), vGlow * 0.25), max(core, halo) * vAlpha);
  }`;

function points(pos, info, vert, uniforms) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uInk: { value: INK }, uAccent: { value: ACCENT }, uWarm: { value: WARM }, ...uniforms },
  });
  const p = new THREE.Points(geo, mat); p.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(p);
  return { scene, geo, mat, u: mat.uniforms };
}

/** Points along a rectangle's outline, w by h, centred, in the xy plane. */
function outline(add, w, h, n, rand, ...rest) {
  for (let i = 0; i < n; i++) {
    const d = rand() * 2 * (w + h);
    let x, y;
    if (d < w) { x = -w / 2 + d; y = h / 2; } else if (d < w + h) { x = w / 2; y = h / 2 - (d - w); }
    else if (d < 2 * w + h) { x = w / 2 - (d - w - h); y = -h / 2; } else { x = -w / 2; y = -h / 2 + (d - 2 * w - h); }
    add(x, y, 0, ...rest);
  }
}

// --- aRoute -----------------------------------------------------------------------------------
const AGENT_Y = 1.75, TAB_Y = -1.75, TAB_W = 2.8, TAB_H = 1.7, MARK_X = [-1.15, 0, 1.15], RING_R = 0.7;
/** One request's run (s): it goes down while the app gathers, the answer comes back, it fades. */
const ROUND = 12;

const ROUTE_VERT = `
  uniform float uTime, uDpr, uActive, uAx, uBuild, uReq, uAns;
  attribute vec4 aInfo; // x: seed, y: kind, z: index (a mark's), w: where along a wire (0 to 1)
  varying float vAlpha, vTint, vWarm, vBrand, vGlow;
  vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float k) {
    float m = 1.0 - k;
    return a * m * m * m + b * 3.0 * m * m * k + c * 3.0 * m * k * k + d * k * k * k;
  }
  // Where a request is at s (0 under the agent's mark, 1 at the tab): an S-curve down into the
  // Relay's ring, then straight on into the tab.
  vec3 route(float s, float ax) {
    vec3 a = vec3(ax, ${AGENT_Y - 0.55}, 0.0), b = vec3(0.0, ${TAB_Y + TAB_H / 2 + 0.06}, 0.0);
    if (s < 0.55) return bez(a, vec3(ax, ${AGENT_Y - 1.25}, 0.0), vec3(0.0, 0.85, 0.0), vec3(0.0), s / 0.55);
    return mix(vec3(0.0), b, (s - 0.55) / 0.45);
  }
  void main() {
    float seed = aInfo.x, kind = aInfo.y, idx = aInfo.z;
    vec3 p = position;
    vAlpha = 0.0; vTint = 0.0; vWarm = 0.0; vBrand = 0.0; vGlow = 0.0;
    float size = 1.4;
    if (kind < 0.5) {
      // A mark: dim until it's the one asking, then lit and a little forward.
      float on = 1.0 - smoothstep(0.0, 0.6, abs(idx - uActive));
      p.y += sin(uTime * 0.9 + seed * 30.0) * 0.012;
      p.z += on * 0.25;
      vAlpha = 0.5 + on * 0.5; vGlow = on * 0.6;
      vBrand = idx > 0.5 && idx < 1.5 ? on : 0.0;
      size = 1.4 + on * 0.7;
    } else if (kind < 1.5) {
      // The Relay: two clean rings turning opposite ways, tipped toward the camera, brighter
      // while a request passes through.
      bool inner = idx > 0.5;
      float a = seed * 6.28318 + uTime * (inner ? -0.55 : 0.3);
      float r = inner ? ${(RING_R * 0.62).toFixed(3)} : ${RING_R.toFixed(3)};
      p = vec3(cos(a) * r, sin(a) * r * 0.42, sin(a) * r * 0.9);
      vAlpha = (inner ? 0.35 : 0.55) + (uReq + uAns) * 0.25; vTint = 1.0; vGlow = 0.3 + uReq * 0.4;
      size = inner ? 1.1 : 1.3;
    } else if (kind < 2.5) {
      // Its core, breathing.
      float pulse = 0.5 + 0.5 * sin(uTime * 2.4);
      p *= 0.85 + pulse * 0.2;
      vAlpha = 0.45 + (uReq + uAns) * 0.35; vTint = 0.7; vGlow = 0.6;
      size = 1.3;
    } else if (kind < 3.5) {
      // The tab's frame and its bar.
      vAlpha = 0.45; size = 1.2;
    } else if (kind < 4.5) {
      // The app, gathering point by point as the agent builds it.
      float on = smoothstep(seed - 0.04, seed, uBuild);
      p.z += (1.0 - on) * 0.6;
      vAlpha = on * 0.9; vTint = step(0.8, fract(seed * 13.1)); vGlow = on * 0.25;
    } else if (kind < 6.5) {
      // The streams, a tight braid along the wire: requests down in the accent, answers up warm.
      bool down = kind < 5.5;
      float s = fract(uTime * (down ? 0.3 : 0.26) + seed);
      float t = down ? s : 1.0 - s;
      float a = seed * 6.28318 + t * 18.0, r = 0.03 * (0.5 + fract(seed * 7.0));
      p = route(t, uAx) + vec3(cos(a) * r, 0.0, sin(a) * r);
      vAlpha = smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.9, s) * (down ? uReq : uAns);
      vTint = down ? 1.0 : 0.0; vWarm = down ? 0.0 : 1.0; vGlow = 0.6;
      size = 1.6;
    } else {
      // The wires, faint and still, so the way reads between requests: one from each mark, and
      // the one on from the Relay.
      float w = aInfo.w;
      bool shared = idx > 2.5;
      float ax = shared ? 0.0 : (idx < 0.5 ? ${MARK_X[0].toFixed(3)} : idx < 1.5 ? ${MARK_X[1].toFixed(3)} : ${MARK_X[2].toFixed(3)});
      float on = shared ? 1.0 : 1.0 - smoothstep(0.0, 0.6, abs(idx - uActive));
      p = route(shared ? 0.55 + w * 0.45 : w * 0.55, ax);
      vAlpha = 0.1 + on * 0.18; vTint = 0.5;
      size = 1.0;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * uDpr * (11.0 / -mv.z);
  }`;

function makeRoute(w, h, dpr, opts, ctx2d) {
  const rand = mulberry(0xa9e7);
  const pos = [], info = [];
  const add = (x, y, z, kind, idx = 0, at = 0) => { pos.push(x, y, z); info.push(rand(), kind, idx, at); };
  opts.marks.forEach((path, i) => {
    const m = sampleMark(path, 950, rand, ctx2d);
    for (let k = 0; k < 950; k++) add(MARK_X[i] + m[k * 2] * 0.9, AGENT_Y - m[k * 2 + 1] * 0.9, 0, 0, i);
  });
  // The rings' points sit evenly round them, so they read as clean circles.
  for (let i = 0; i < 520; i++) { add(0, 0, 0, 1, 0); info[info.length - 4] = i / 520; }
  for (let i = 0; i < 260; i++) { add(0, 0, 0, 1, 1); info[info.length - 4] = i / 260; }
  for (let i = 0; i < 240; i++) { const a = rand() * Math.PI * 2, b = Math.acos(rand() * 2 - 1), r = Math.cbrt(rand()) * 0.16; add(Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r, 2); }
  outline((x, y, z, k) => add(x, y + TAB_Y, z, k), TAB_W, TAB_H, 1100, rand, 3);
  for (let i = 0; i < 220; i++) add(-TAB_W / 2 + (i / 220) * TAB_W, TAB_Y + TAB_H / 2 - 0.2, 0, 3);
  const shape = sampleShape("app", 1900, rand);
  for (let i = 0; i < 1900; i++) add(shape[i * 2] * TAB_W * 0.58, TAB_Y - 0.08 - shape[i * 2 + 1] * TAB_H * 0.72, 0, 4);
  for (let i = 0; i < 420; i++) add(0, 0, 0, 5);
  for (let i = 0; i < 300; i++) add(0, 0, 0, 6);
  for (let m = 0; m < 4; m++) for (let i = 0; i < 90; i++) add(0, 0, 0, 7, m, i / 89);
  const b = points(pos, info, ROUTE_VERT, {
    uDpr: { value: dpr }, uActive: { value: 0 }, uAx: { value: MARK_X[0] }, uBuild: { value: 0 }, uReq: { value: 0 }, uAns: { value: 0 }, uBrand: { value: CLAUDE },
  });
  return { ...b, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), spec: { route: true }, w, h };
}

/** Where a round is at t: which agent asks, how built the app is, and how strong each stream is. */
function roundAt(t, reduced) {
  if (reduced) return { active: 2, build: 1, req: 0.8, ans: 0.8 };
  // The worker's clock can start a hair below 0: a negative round would ask for MARK_X[-1].
  t = Math.max(0, t);
  const n = Math.floor(t / ROUND), c = t % ROUND;
  const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  return {
    active: n % 3,
    build: c < 1.2 ? 0 : c < 7.5 ? ease((c - 1.2) / 6.3) : c < 10.6 ? 1 : 1 - ease((c - 10.6) / 1.4),
    req: ease(c / 0.8) * (1 - ease((c - 7) / 1)),
    ans: ease((c - 6.6) / 1) * (1 - ease((c - 10.2) / 1)),
  };
}

// --- aTogether --------------------------------------------------------------------------------
const WIN_X = 1.6, WIN_W = 2.5, WIN_H = 1.65, WIN_YAW = 0.32, TRAIL = 36;

const TOGETHER_VERT = `
  uniform float uTime, uDpr, uPulse;
  attribute vec4 aInfo; // x: seed, y: kind, z: window (0 left, 1 right) or a comet's person, w: a comet's place in its trail
  varying float vAlpha, vTint, vWarm, vBrand, vGlow;
  vec3 onWindow(vec2 l, float win, float lift) {
    float side = win < 0.5 ? -1.0 : 1.0, yaw = -side * ${WIN_YAW};
    return vec3(side * ${WIN_X} + l.x * cos(yaw), l.y, -l.x * sin(yaw) + lift);
  }
  // Each person's pointer, wandering over the app: the same place in both windows.
  vec2 pointer(float who, float t) {
    return who < 0.5 ? vec2(sin(t * 0.83) * 0.78, sin(t * 1.21 + 1.0) * 0.45) : vec2(sin(t * 0.67 + 2.0) * 0.78, cos(t * 1.03) * 0.45);
  }
  void main() {
    float seed = aInfo.x, kind = aInfo.y, idx = aInfo.z;
    vec3 p = position;
    vAlpha = 0.0; vTint = 0.0; vWarm = 0.0; vBrand = 0.0; vGlow = 0.0;
    float size = 1.3;
    if (kind < 0.5) {
      p = onWindow(position.xy, idx, 0.0);
      vAlpha = 0.4;
    } else if (kind < 1.5) {
      // The shared app: an edit lights the same place in both windows at once.
      float lit = exp(-pow((position.x - uPulse) / 0.16, 2.0)) * step(0.0, uPulse + 2.0);
      p = onWindow(position.xy, idx, 0.0);
      p.y += sin(uTime * 0.8 + seed * 30.0) * 0.008;
      vAlpha = 0.55 + lit * 0.4; vTint = max(step(0.8, fract(seed * 13.1)), lit); vGlow = lit * 0.6;
    } else if (kind < 2.5) {
      // The session's stream between the two, both ways.
      bool there = idx < 0.5;
      float s = fract(uTime * 0.3 + seed);
      float k = there ? s : 1.0 - s;
      vec3 a = vec3(-${WIN_X}, ${WIN_H / 2 + 0.06}, 0.1), c = vec3(${WIN_X}, ${WIN_H / 2 + 0.06}, 0.1), m = vec3(0.0, 2.6, 0.9);
      p = mix(mix(a, m, k), mix(m, c, k), k);
      float j = seed * 50.0;
      p += vec3(cos(j), sin(j * 1.3), sin(j)) * 0.04;
      vAlpha = sin(s * 3.14159) * 0.9; vTint = there ? 1.0 : 0.0; vWarm = there ? 0.0 : 1.0; vGlow = 0.6;
      size = 1.6;
    } else {
      // A pointer and its trail, in its person's colour, in each window.
      float who = floor(idx / 2.0), win = mod(idx, 2.0), lag = aInfo.w;
      vec2 at = pointer(who, uTime - lag * 0.9);
      p = onWindow(at + (vec2(fract(seed * 3.7), fract(seed * 5.3)) - 0.5) * 0.02, win, 0.05);
      vAlpha = (1.0 - lag) * (1.0 - lag) * 0.95;
      vTint = who < 0.5 ? 1.0 : 0.0; vBrand = who < 0.5 ? 0.0 : 1.0; vGlow = (1.0 - lag) * 0.8;
      size = 1.2 + (1.0 - lag) * 1.6;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * uDpr * (11.0 / -mv.z);
  }`;

function makeTogether(w, h, dpr) {
  const rand = mulberry(0x70e7);
  const pos = [], info = [];
  const add = (x, y, z, kind, idx = 0, lag = 0) => { pos.push(x, y, z); info.push(rand(), kind, idx, lag); };
  const shape = sampleShape("site", 1100, rand);
  for (const win of [0, 1]) {
    outline((x, y, z) => add(x, y, z, 0, win), WIN_W, WIN_H, 420, rand);
    for (let i = 0; i < 70; i++) add(-WIN_W / 2 + rand() * WIN_W, WIN_H / 2 - 0.18, 0, 0, win);
    // The same project in both: the same points, in the same places.
    for (let i = 0; i < 1100; i++) add(shape[i * 2] * WIN_W * 0.6, -0.06 - shape[i * 2 + 1] * WIN_H * 0.74, 0, 1, win);
  }
  for (let i = 0; i < 200; i++) add(0, 0, 0, 2, i % 2);
  for (const who of [0, 1]) for (const win of [0, 1]) for (let i = 0; i < TRAIL; i++) add(0, 0, 0, 3, who * 2 + win, i / TRAIL);
  const b = points(pos, info, TOGETHER_VERT, { uDpr: { value: dpr }, uPulse: { value: -9 }, uBrand: { value: ROSE } });
  return { ...b, camera: new THREE.PerspectiveCamera(30, w / h, 0.1, 100), spec: { together: true }, w, h };
}

/** An edit's light sweeping across the shared app every few seconds (x, in the window's units). */
function pulseAt(t, reduced) {
  if (reduced) return 0.2;
  const c = t % 4.5;
  return c < 1.6 ? -1.2 + (c / 1.6) * 2.4 : -9;
}

/** Puts a perspective camera at yaw and pitch round the origin, far enough to fit w by h units. */
function frame(cam, w, h, fitW, fitH, yaw, pitch, y = 0) {
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  const dist = Math.max(fitH / 2 / tan, fitW / 2 / (tan * (w / h)));
  cam.aspect = w / h;
  cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, y + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
  cam.lookAt(0, y, 0);
  cam.updateProjectionMatrix();
  // The labels are projected before the frame renders: the camera's world matrix has to be current
  // now, or reduced motion's one still frame places them with the previous camera.
  cam.updateMatrixWorld();
}

/** Who's asking, by mark (opts.marks' order), then the Relay and the tab. The first and last sit
 * centred on their point (agentsCss.ts). */
const ASKERS = ["Codex", "Claude Code", "Cursor"];
const LABELS = ["Noveo Relay · loopback", "noveo.dev/app in your browser"];
const LABELS_NARROW = ["Noveo Relay", "Your tab"];

/**
 * The page's scenes, for createRunner (sceneRunner.js). `opts.marks`: the agents' marks (24-unit
 * paths: OpenAI's, Claude's, Cursor's), drawn in that order, the second in Claude's colour.
 */
export function agentsKit(env, opts) {
  const { dpr, reduced, ctx2d, emit } = env;
  const sky = platformKit(env, { mark: opts.marks[0], hex: "ffffff", runtimeMark: opts.marks[0], runtimeHex: "ffffff", shape: "app" });
  const v3 = new THREE.Vector3();
  return {
    build(v, w, h) {
      if (v.name === "aRoute") return makeRoute(w, h, dpr, opts, ctx2d);
      if (v.name === "aTogether") return makeTogether(w, h, dpr);
      return sky.build(v, w, h);
    },
    update(v, b, t) {
      if (!b.spec.route && !b.spec.together) return sky.update(v, b, t);
      const u = b.u, w = b.w, h = b.h;
      const dt = v.tLast === undefined ? 1 / 60 : Math.min(0.25, Math.max(0, t - v.tLast)), f = 1 - Math.pow(0.95, dt * 60);
      v.tLast = t;
      v.lean[0] += (v.pointer[0] - v.lean[0]) * f; v.lean[1] += (v.pointer[1] - v.lean[1]) * f;
      const turn = reduced ? 0 : Math.sin(t * 0.16);
      if (b.spec.route) {
        const r = roundAt(t, reduced);
        u.uActive.value = r.active; u.uBuild.value = r.build; u.uReq.value = r.req; u.uAns.value = r.ans;
        // The stream's top follows the asking mark, eased, so the switch reads as a move.
        u.uAx.value += (MARK_X[r.active] - u.uAx.value) * (reduced ? 1 : f * 0.6);
        // A small swing: the tab is flat, and more turns it into a trapezoid.
        frame(b.camera, w, h, 3.9, 5.6, turn * 0.12 + v.lean[0] * 0.16, 0.14 + v.lean[1] * 0.08, -0.32);
        if (v.labels) {
          const at = (x, y, z, dx) => { v3.set(x, y, z).project(b.camera); return [((v3.x + 1) / 2) * w + dx, ((1 - v3.y) / 2) * h, 1]; };
          const [relay, tab] = w < 520 ? LABELS_NARROW : LABELS;
          // The asker's name rides above its mark as the stream's top moves to it.
          emit(`labels:${v.name}`, { texts: [ASKERS[r.active] ?? "", relay, tab], at: [at(u.uAx.value, AGENT_Y + 0.66, 0.25, 0), at(RING_R + 0.18, 0, 0, 6), at(0, TAB_Y - TAB_H / 2 - 0.24, 0, 0)] });
        }
      } else {
        u.uPulse.value = pulseAt(t, reduced);
        frame(b.camera, w, h, 6.4, 3.3, turn * 0.2 + v.lean[0] * 0.3, 0.12 + v.lean[1] * 0.1, 0.42);
      }
    },
  };
}
