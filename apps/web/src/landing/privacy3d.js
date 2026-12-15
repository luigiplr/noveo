// The privacy section's picture (scenes.js bPrivacy), in 3D points. One frame throughout: your
// computer on the left, our servers faint at the top right, and on the right whoever the point is
// about. What's on the screen and what flows out of it changes with each point in the list beside
// it, and nothing ever flows to our servers. The list lights in step (data-cycle); the pointer on
// an item holds its picture. Points that stay put (the frame) don't move in a swap.
//   0 saved in your browser   code, a chat and a key on your screen
//   1 straight to your AI     a stream from your screen to the provider
//   2 no account              you, on your side; our servers hold nothing
//   3 sharing is sealed       a sealed stream to a friend's browser
//   4 open source             </> on your screen
//   5 your computer           the app, Linux and the Relay on your machine, out to the internet

/** Seconds each picture holds, and how long one takes to melt into the next. */
export const PRIVACY_EVERY = 4.6;
export const PRIVACY_SWAP = 1.5;
export const PRIVACY_N = 7000;

// kind: 7.x a provider's logo (x its index), 8/9 the earth's sea/land (components/factory/earth.ts). 0 ink, 1 accent, 2 flow (accent, along its curve), 3 blocked flow (stops at the middle and
// breaks), 4 ghost (our servers, faint), 5 dust, 6 danger (the wall, the slash).
import { EARTH_GLSL } from "@/components/factory/earth";

export const PRIVACY_VERT = `
  uniform float uTime, uDpr, uMorph, uLogos, uSince;
  attribute vec3 aA1, aA2, aB0, aB1, aB2;
  attribute vec4 aInfo; // seed, kind before, kind after, speed
  varying float vAlpha, vTint, vGlow, vDanger;
  ${EARTH_GLSL}
  vec3 bez(vec3 a, vec3 c, vec3 b, float t) { return mix(mix(a, c, t), mix(c, b, t), t); }
  // Where a point is in one picture, and how it looks there: alpha, tint, glow, danger.
  vec3 place(vec3 p0, vec3 p1, vec3 p2, float kind, float ph, float sp, float since, out vec4 look) {
    vec3 wob = vec3(sin(uTime * 1.1 + ph * 30.0), cos(uTime * 0.9 + ph * 20.0), sin(uTime * 0.7 + ph * 11.0)) * 0.004;
    if (kind > 1.5 && kind < 3.5) {
      float t = fract(uTime * sp + ph);
      if (kind < 2.5) {
        look = vec4(0.9 * smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.9, 1.0, t)), 1.0, 0.7, 0.0);
        return bez(p0, p1, p2, t) + wob * 2.0;
      }
      float stop = 0.47, past = max(0.0, t - stop) / (1.0 - stop);
      vec3 p = bez(p0, p1, p2, min(t, stop)) + vec3(-past * 0.35, (fract(ph * 3.3) - 0.5) * past * 0.9, (fract(ph * 5.7) - 0.5) * past * 0.5);
      look = vec4(0.75 * smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.0, 0.6, past)), 0.0, 0.0, smoothstep(0.0, 0.15, past) * 0.85);
      return p;
    }
    if (kind > 9.5) {
      // No account: a sign-up form (10) that falls apart into dust, then the app (11 ink, 12 accent) under it.
      vec3 dir = normalize(vec3(sin(ph * 91.0), cos(ph * 37.0) + 0.6, sin(ph * 53.0) + 0.01));
      if (kind < 10.5) { float d = smoothstep(1.3, 2.4, since + fract(ph * 5.3) * 0.4); look = vec4(0.85 * (1.0 - d), 0.0, 0.0, 0.0); return p0 + wob + dir * d * d * 0.9; }
      float f = smoothstep(2.1, 2.9, since + fract(ph * 3.1) * 0.3);
      look = kind < 11.5 ? vec4(0.62 * f, 0.0, 0.0, 0.0) : vec4(0.95 * f, 1.0, 0.4 * f, 0.0);
      return p0 + wob - dir * (1.0 - f) * 0.15;
    }
    if (kind > 7.95) {
      // The earth: p0 its centre, p1 the point on the unit sphere, p2.x the radius.
      vec3 r = earthTurn(p1, uTime), e = earthLook(r, kind - 8.0);
      look = vec4(e.x * 0.85, e.z, 0.0, 0.0);
      return p0 + vec3(r.x, r.y, r.z) * p2.x;
    }
    if (kind > 6.5) {
      // A provider's logo: one at a time, each melting out as the next melts in.
      float idx = floor((kind - 7.0) * 10.0 + 0.5), turn = uTime / 2.2, cur = mod(floor(turn), uLogos), f = fract(turn);
      float on = (1.0 - step(0.5, abs(idx - cur))) * smoothstep(0.0, 0.25, f) * (1.0 - smoothstep(0.8, 1.0, f));
      vec3 off = normalize(vec3(sin(ph * 91.0), cos(ph * 37.0), sin(ph * 53.0) + 0.01)) * 0.18 * (1.0 - on);
      look = vec4(0.95 * on, 0.35, 0.3 * on, 0.0);
      return p0 + off + wob;
    }
    if (kind > 4.5 && kind < 5.5) {
      look = vec4(0.05, 0.0, 0.0, 0.0);
      return p0 + vec3(sin(uTime * 0.3 + ph * 6.28), cos(uTime * 0.25 + ph * 5.0), 0.0) * 0.08;
    }
    if (kind < 0.5) look = vec4(0.62, 0.0, 0.0, 0.0);
    else if (kind < 1.5) { float w = 0.5 + 0.5 * sin(uTime * 1.9 - (p0.x + p0.y) * 3.0); look = vec4(0.95, 1.0, w * w * 0.8, 0.0); }
    else if (kind < 4.5) look = vec4(0.3, 0.0, 0.0, 0.0);
    else look = vec4(0.75, 0.0, 0.0, 0.9);
    return p0 + wob;
  }
  void main() {
    float ph = aInfo.x, sp = aInfo.w;
    vec4 la, lb;
    vec3 a = place(position, aA1, aA2, aInfo.y, ph, sp, 99.0, la);
    vec3 b = place(aB0, aB1, aB2, aInfo.z, ph, sp, uSince, lb);
    float e = smoothstep(fract(ph * 7.31) * 0.35, 0.65 + fract(ph * 7.31) * 0.35, uMorph);
    vec3 swirl = normalize(vec3(sin(ph * 91.0), cos(ph * 37.0), sin(ph * 53.0) + 0.01)) * (0.25 + 0.35 * fract(ph * 3.7));
    // Only what moves swirls: the frame's points stay where they are.
    vec3 p = mix(a, b, e) + swirl * sin(e * 3.14159) * min(1.0, length(aB0 - position) * 1.5);
    vec4 l = mix(la, lb, e);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uDpr * (1.0 + 0.3 * l.y) * clamp(22.0 / -mv.z, 1.2, 3.2);
    vAlpha = l.x; vTint = l.y; vGlow = l.z; vDanger = l.w;
  }`;

/**
 * The pictures, each PRIVACY_N points of {p0, p1, p2, kind}: a point's place, or for a flow the
 * start, bend and end of its curve. The frame's points come first and in the same order in every
 * picture, so they hold still through a swap; the rest are shuffled, so each melts somewhere new.
 * Lines are sampled evenly (a little jitter, no clumps) so they read as clean dotted strokes.
 * `onRoundRect(x, y, w, h, r, u)` gives a point on a rounded rect's edge. `LABELS` are what the
 * page writes beside the right-hand object, per picture.
 */
export const PRIVACY_LABELS = ["", "Your AI", "", "A friend", "", "The internet"];
export const PRIVACY_SPOTS = { computer: [-1.15, -1.62, 0], servers: [2.15, 1.72, 0], right: [2.15, -1.32, 0] };

export function privacyShapes(onRoundRect, rand, logos = [], sample = () => [], earth = []) {
  const jit = (s) => (rand() - 0.5) * s;
  const D = 120; // points per unit of stroke
  const kit = () => {
    const pts = [];
    const at = (x, y, kind, z = jit(0.03)) => pts.push({ p0: [x, y, z], p1: [x, y, z], p2: [x, y, z], kind });
    const even = (n, f) => { for (let i = 0; i < n; i++) f((i + 0.5 + jit(0.4)) / n); };
    const rect = (cx, cy, w, h, r, kind, d = D) => even(Math.round((2 * (w + h)) * d), (u) => { const [x, y] = onRoundRect(cx - w / 2, cy - h / 2, w, h, r, u); at(x + jit(0.006), y + jit(0.006), kind); });
    const dashed = (cx, cy, w, h, kind) => even(Math.round(2 * (w + h) * D), (u) => { if (Math.floor(u * 2 * (w + h) / 0.06) % 2) return; const [x, y] = onRoundRect(cx - w / 2, cy - h / 2, w, h, 0.08, u); at(x, y, kind); });
    const line = (x0, y0, x1, y1, kind, d = D) => even(Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) * d)), (t) => at(x0 + (x1 - x0) * t + jit(0.006), y0 + (y1 - y0) * t + jit(0.006), kind));
    const arc = (cx, cy, r, kind, from = 0, to = Math.PI * 2, d = D) => even(Math.max(6, Math.round(r * Math.abs(to - from) * d)), (t) => { const a = from + (to - from) * t; at(cx + Math.cos(a) * r, cy + Math.sin(a) * r, kind); });
    const sphere = (cx, cy, r, n, kind) => { const g = Math.PI * (3 - Math.sqrt(5)); for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, s = Math.sqrt(1 - y * y), a = g * i; const p = [cx + Math.cos(a) * s * r, cy + y * r, Math.sin(a) * s * r]; pts.push({ p0: p, p1: p, p2: p, kind }); } };
    const flow = (a, c, b, n, kind = 2, spread = 0.05) => { for (let i = 0; i < n; i++) { const o = [jit(spread), jit(spread), jit(spread * 1.5)]; pts.push({ p0: a.map((v, k) => v + o[k] * 0.4), p1: c.map((v, k) => v + o[k] * 1.6), p2: b.map((v, k) => v + o[k] * 0.4), kind }); } };
    const win = (cx, cy, w, h, kind = 0) => { rect(cx, cy, w, h, 0.07, kind); line(cx - w / 2 + 0.02, cy + h / 2 - 0.16, cx + w / 2 - 0.02, cy + h / 2 - 0.16, kind, 90); [0, 1, 2].forEach((k) => arc(cx - w / 2 + 0.11 + k * 0.08, cy + h / 2 - 0.08, 0.018, kind, 0, Math.PI * 2, 400)); };
    const padlock = (cx, cy, s, kind = 1) => { rect(cx, cy - 0.1 * s, 0.5 * s, 0.38 * s, 0.05 * s, kind); arc(cx, cy + 0.09 * s, 0.15 * s, kind, 0, Math.PI); line(cx - 0.15 * s, cy + 0.09 * s, cx - 0.15 * s, cy, kind); line(cx + 0.15 * s, cy + 0.09 * s, cx + 0.15 * s, cy, kind); arc(cx, cy - 0.09 * s, 0.035 * s, kind, 0, Math.PI * 2, 400); };
    const person = (cx, cy, s, kind = 1) => { arc(cx, cy + 0.2 * s, 0.17 * s, kind); arc(cx, cy - 0.32 * s, 0.34 * s, kind, 0.12, Math.PI - 0.12); line(cx - 0.333 * s, cy - 0.28 * s, cx + 0.333 * s, cy - 0.28 * s, kind); };
    const globe = (cx, cy, r) => earth.forEach(([x, y, z, land]) => pts.push({ p0: [cx, cy, 0], p1: [x, y, z], p2: [r, 0, 0], kind: 8 + land }));
    return { pts, at, rect, dashed, line, arc, sphere, flow, win, padlock, person, globe };
  };

  // Your computer (a laptop) and our servers (faint, dashed, empty): the same in every picture.
  const SX = -1.15, SY = 0.15, SW = 3.3, SH = 2.1;
  const frame = (k) => {
    k.rect(SX, SY, SW, SH, 0.1, 0);
    k.line(SX - SW / 2 - 0.25, SY - SH / 2 - 0.16, SX + SW / 2 + 0.25, SY - SH / 2 - 0.16, 0);
    k.line(SX - SW / 2 - 0.25, SY - SH / 2 - 0.16, SX - SW / 2, SY - SH / 2 - 0.04, 0, 100);
    k.line(SX + SW / 2 + 0.25, SY - SH / 2 - 0.16, SX + SW / 2, SY - SH / 2 - 0.04, 0, 100);
    k.dashed(2.15, 1.15, 1.2, 0.72, 4);
    [1.32, 1.15, 0.98].forEach((y) => { k.line(1.72, y, 2.3, y, 4, 60); k.arc(2.5, y, 0.025, 4, 0, Math.PI * 2, 300); });
  };
  const exit = [SX + SW / 2, SY - 0.35, 0];
  const R = [2.15, -0.55, 0];
  const toRight = (k, n, kind = 2, lift = 0.1) => { k.flow(exit, [(exit[0] + R[0]) / 2 - 0.2, (exit[1] + R[1]) / 2 - lift, 0.1], [R[0] - 0.55, R[1], 0], n, kind); };
  const fromRight = (k, n, lift = 0.4) => { k.flow([R[0] - 0.55, R[1] - 0.12, 0], [(exit[0] + R[0]) / 2 - 0.2, (exit[1] + R[1]) / 2 - lift, 0.1], [exit[0], exit[1] - 0.12, 0], n); };

  const pics = [
    // 0 Saved in your browser: a file of code, a chat and a key, on your screen.
    (k) => {
      k.win(SX, SY - 0.05, 2.9, 1.75);
      [-0.95, 0, 0.95].forEach((x) => k.rect(SX + x, SY - 0.2, 0.78, 1.0, 0.06, 0));
      [0.15, 0.03, -0.09, -0.21, -0.33].forEach((y, i) => k.line(SX - 1.24, SY + y, SX - 1.24 + [0.48, 0.34, 0.54, 0.28, 0.42][i], SY + y, 1));
      k.rect(SX - 0.08, SY + 0.07, 0.44, 0.16, 0.07, 0); k.rect(SX + 0.08, SY - 0.17, 0.44, 0.16, 0.07, 1); k.rect(SX - 0.08, SY - 0.41, 0.4, 0.16, 0.07, 0);
      k.arc(SX + 0.8, SY - 0.15, 0.11, 1); k.line(SX + 0.91, SY - 0.15, SX + 1.22, SY - 0.15, 1); k.line(SX + 1.12, SY - 0.15, SX + 1.12, SY - 0.25, 1); k.line(SX + 1.2, SY - 0.15, SX + 1.2, SY - 0.27, 1);
    },
    // 1 Straight to your AI: a chat on your screen, streaming to the provider and back.
    (k) => {
      k.win(SX, SY - 0.05, 2.9, 1.75);
      k.rect(SX - 0.5, SY + 0.25, 1.3, 0.24, 0.1, 0); k.rect(SX + 0.35, SY - 0.12, 1.5, 0.24, 0.1, 1); k.rect(SX - 0.6, SY - 0.49, 1.1, 0.24, 0.1, 0);
      k.arc(R[0], R[1], 0.52, 0);
      logos.forEach((d, i) => sample(d, 0.7).forEach((q) => k.at(R[0] + q.x * 0.56, R[1] - q.y * 0.56, 7 + i / 10)));
      toRight(k, 200); fromRight(k, 130);
    },
    // 2 No account: a sign-up form shows, falls apart, and the app is already there under it.
    (k) => {
      k.win(SX, SY - 0.05, 2.9, 1.75);
      k.rect(SX, SY - 0.2, 1.3, 1.2, 0.08, 10); k.line(SX - 0.4, SY + 0.22, SX + 0.1, SY + 0.22, 10);
      k.rect(SX, SY - 0.06, 1.0, 0.18, 0.06, 10); k.rect(SX, SY - 0.32, 1.0, 0.18, 0.06, 10); k.rect(SX, SY - 0.6, 1.0, 0.2, 0.1, 10);
      k.rect(SX - 1.05, SY - 0.2, 0.6, 1.3, 0.05, 11);
      [0.3, 0.16, 0.02].forEach((y) => k.line(SX - 1.25, SY + y, SX - 0.88, SY + y, 11, 110));
      k.rect(SX - 0.05, SY + 0.3, 1.05, 0.18, 0.08, 11); k.rect(SX + 0.55, SY + 0.02, 1.05, 0.18, 0.08, 12); k.rect(SX + 0.05, SY - 0.26, 1.25, 0.18, 0.08, 11);
      k.rect(SX + 0.35, SY - 0.62, 1.7, 0.2, 0.1, 12);
    },
    // 3 Sharing is sealed: a sealed stream to a friend's browser.
    (k) => {
      k.win(SX, SY - 0.05, 2.9, 1.75);
      [0.25, 0.1, -0.05, -0.2, -0.35].forEach((y, i) => k.line(SX - 1.1, SY + y, SX - 1.1 + [1.2, 0.8, 1.5, 0.6, 1.0][i], SY + y, 0, 110));
      k.win(R[0], R[1], 1.2, 0.85);
      [0.05, -0.08, -0.21].forEach((y, i) => k.line(R[0] - 0.45, R[1] + y, R[0] - 0.45 + [0.6, 0.4, 0.7][i], R[1] + y, 0, 110));
      k.padlock((exit[0] + R[0] - 0.6) / 2, (exit[1] + R[1]) / 2 - 0.02, 0.9);
      k.flow(exit, [(exit[0] + R[0]) / 2 - 0.3, exit[1] - 0.15, 0.1], [R[0] - 0.6, R[1] + 0.06, 0], 150);
      k.flow([R[0] - 0.6, R[1] - 0.1, 0], [(exit[0] + R[0]) / 2 - 0.3, R[1] - 0.15, 0.1], [exit[0], exit[1] - 0.12, 0], 110);
    },
    // 4 Open source: </> on your screen.
    (k) => {
      k.win(SX, SY - 0.05, 2.9, 1.75);
      k.line(SX - 0.4, SY + 0.22, SX - 0.78, SY - 0.12, 1); k.line(SX - 0.78, SY - 0.12, SX - 0.4, SY - 0.46, 1);
      k.line(SX + 0.4, SY + 0.22, SX + 0.78, SY - 0.12, 1); k.line(SX + 0.78, SY - 0.12, SX + 0.4, SY - 0.46, 1);
      k.line(SX + 0.14, SY + 0.28, SX - 0.14, SY - 0.52, 1);
    },
    // 5 Your computer does the work: your app, Linux and the Relay, then out to the internet.
    (k) => {
      k.win(SX - 0.55, SY + 0.12, 1.6, 1.1);
      [0.15, 0.02, -0.11].forEach((y, i) => k.line(SX - 1.15, SY + y, SX - 1.15 + [0.9, 0.6, 1.1][i], SY + y, 1, 110));
      k.rect(SX + 0.85, SY + 0.32, 0.62, 0.62, 0.06, 0); k.rect(SX + 0.85, SY + 0.32, 0.36, 0.36, 0.03, 0);
      [-0.2, 0, 0.2].forEach((d) => { k.line(SX + 0.85 + d, SY + 0.63, SX + 0.85 + d, SY + 0.72, 0, 200); k.line(SX + 0.85 + d, SY + 0.01, SX + 0.85 + d, SY - 0.08, 0, 200); });
      k.rect(SX + 0.85, SY - 0.48, 0.62, 0.36, 0.05, 1); k.line(SX + 0.65, SY - 0.48, SX + 1.05, SY - 0.48, 1, 120);
      k.flow([SX + 0.25, SY + 0.0, 0], [SX + 0.5, SY + 0.2, 0.05], [SX + 0.54, SY + 0.32, 0], 40);
      k.flow([SX + 0.85, SY - 0.05, 0], [SX + 0.9, SY - 0.2, 0.05], [SX + 0.85, SY - 0.3, 0], 30);
      k.globe(R[0], R[1], 0.55);
      k.flow([SX + 1.16, SY - 0.48, 0], [(SX + 1.16 + R[0]) / 2, SY - 0.6, 0.1], [R[0] - 0.55, R[1] + 0.04, 0], 170);
    },
  ];

  const f = kit(); frame(f);
  const fixed = f.pts;
  return pics.map((draw) => {
    const k = kit();
    draw(k);
    const pts = k.pts;
    for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
    const room = PRIVACY_N - fixed.length;
    pts.length = Math.min(pts.length, room);
    while (pts.length < room) { const p = [jit(7), jit(4.2), jit(1.5) - 0.5]; pts.push({ p0: p, p1: p, p2: p, kind: 5 }); }
    return [...fixed, ...pts];
  });
}
