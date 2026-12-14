// The picture in the share sheet (ShareSheet.tsx), in the factory's points: the project as a
// small window, and everyone here as a cursor on it, each with a name tag, wandering, clicking
// now and then, a short trail behind. Empty seats are ghost cursors waiting round the window.
// Starting a session sends a ring out from your cursor; someone joining flies in from a seat, and
// a line of points runs from your cursor to theirs, flickering while it connects, then flowing
// both ways. A link through a TURN relay bends up through a small diamond above, and the people
// here link to each other faintly, as their browsers do. One THREE.Points draw call, its points
// written each frame; a renderer of its own, made when the sheet opens and let go when it
// closes. Imported only with it. Before sharing, up to three invited cursors come and go, each on
// its own loop, to show what sharing does; they leave as soon as the session is live.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer, Color } from "three";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";
import { COLORS } from "@/collab/identity";

type SharePeer = { id: number; color: string; link: "direct" | "relay" | "connecting" | null };
/** What the picture shows: your colour, whether the session is live, and everyone else here. */
export type ShareView = { me: string; live: boolean; peers: SharePeer[] };
export type ShareScene = { update(view: ShareView): void; dispose(): void };

const VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aAlpha;
attribute float aSize;
uniform float uDpr;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vColor, (1.0 - smoothstep(0.2, 0.5, d)) * vAlpha);
}`;

const MAX = 2600;
const SEATS = 5;
/** Which seat the next person takes: spread round the window rather than side by side. */
const ORDER = [0, 2, 4, 1, 3];
const PULSE = 84, FLOW = 26, MESH = 9, DUST = 70, TRAIL = 7;
/**
 * The demo's people (negative ids, never a real peer's), their colours from the session's. Each
 * comes in at `at` seconds into the loop and stays `stay`: one to three here at a time.
 */
const DEMO = [
  { id: -1, color: COLORS[6]!, at: 0.5, stay: 7 },
  { id: -2, color: COLORS[2]!, at: 2.6, stay: 4.5 },
  { id: -3, color: COLORS[4]!, at: 5.4, stay: 6 },
];
const LOOP_S = 10;

/** The pointer's outline, tip at (0, 0), in px at scale 1. */
const ARROW: [number, number][] = [[0, 0], [0, 16.5], [4.3, 12.6], [7.2, 19.2], [9.8, 18.1], [6.9, 11.7], [12.2, 11.7]];
/** A cursor's size: yours, the people here's, an empty seat's. */
const ME_SC = 1.3, THEM_SC = 1.15, GHOST_SC = 0.95;

type Person = { color: Color; link: SharePeer["link"]; seat: number; t: number; dir: 1 | -1; lp: number; phase: number };

/** `n` points evenly round a closed polygon. */
function perimeter(poly: [number, number][], n: number): Float32Array {
  const lens = poly.map(([x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]!; return Math.hypot(u - x, v - y); });
  const total = lens.reduce((a, b) => a + b, 0), out = new Float32Array(n * 2);
  for (let k = 0, i = 0, acc = 0; k < n; k++) {
    const d = (k / n) * total;
    while (acc + lens[i]! < d) acc += lens[i++]!;
    const f = (d - acc) / lens[i]!, [x, y] = poly[i]!, [u, v] = poly[(i + 1) % poly.length]!;
    out[k * 2] = x + (u - x) * f; out[k * 2 + 1] = y + (v - y) * f;
  }
  return out;
}

/** A grid of points inside a polygon, `step` px apart, a little jittered. */
function fill(poly: [number, number][], step: number, rand: () => number): Float32Array {
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const out: number[] = [];
  for (let y = step / 2; y < 20; y += step) for (let x = step / 2; x < 13; x += step) {
    const jx = x + (rand() - 0.5) * step * 0.4, jy = y + (rand() - 0.5) * step * 0.4;
    if (inside(jx, jy)) out.push(jx, jy);
  }
  return Float32Array.from(out);
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const backOut = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
const WHITE = new Color(1, 1, 1);

export function createShareScene(container: HTMLElement, opts: { still: boolean; dark: boolean; fg: string; view: ShareView }): ShareScene {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  const camera = new OrthographicCamera(0, 1, 0, 1, -10, 10);

  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), alpha = new Float32Array(MAX), size = new Float32Array(MAX);
  const geometry = new BufferGeometry();
  const attrs = {
    position: new BufferAttribute(pos, 3), aColor: new BufferAttribute(col, 3), aAlpha: new BufferAttribute(alpha, 1), aSize: new BufferAttribute(size, 1),
  };
  for (const [name, a] of Object.entries(attrs)) geometry.setAttribute(name, a);
  const attrList = Object.values(attrs);
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { uDpr: { value: dpr } },
    transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  const rand = mulberry(0x5a4e);
  const edge = perimeter(ARROW, 40), body = fill(ARROW, 1.55, rand);
  const dust = Float32Array.from({ length: DUST * 3 }, () => rand());
  const fg = cssColor(opts.fg);
  const people = new Map<number, Person>();
  const seatAlpha = new Float32Array(SEATS);
  /** Which seats someone has taken, worked out once a frame. */
  const seatTaken = new Uint8Array(SEATS);
  let me = cssColor(opts.view.me);
  let live = opts.view.live, pulse = 1, relayA = 0, time = 0;
  let w = 0, h = 0, cx = 0, cy = 0, ww = 0, wh = 0;
  let n = 0;

  const put = (x: number, y: number, c: Color, a: number, s: number) => {
    if (n >= MAX || a <= 0.004) return;
    pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = 0;
    col[n * 3] = c.r; col[n * 3 + 1] = c.g; col[n * 3 + 2] = c.b;
    alpha[n] = a; size[n] = s;
    n++;
  };
  const line = (ax: number, ay: number, bx: number, by: number, step: number, c: Color, a: number, s: number) => {
    const k = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let i = 0; i <= k; i++) put(ax + ((bx - ax) * i) / k, ay + ((by - ay) * i) / k, c, a, s);
  };

  /** A cursor at its tip (x, y): filled in its colour, its edge crisp, a name tag under it. `ghost` draws the edge only. */
  const cursor = (x: number, y: number, c: Color, a: number, sc: number, ghost = false) => {
    if (!ghost) for (let i = 0; i < body.length / 2; i++) put(x + body[i * 2]! * sc, y + body[i * 2 + 1]! * sc, c, a * 0.9, 2.2);
    // A light rim, as a real pointer's, so it holds its shape over the page.
    for (let i = 0; i < edge.length / 2; i++) put(x + edge[i * 2]! * sc, y + edge[i * 2 + 1]! * sc, ghost ? fg : WHITE, a * (ghost ? 0.7 : 0.5), ghost ? 1.5 : 1.5);
    if (ghost) return;
    // The tag: a small pill of points, a word's worth of light marks across it.
    const tx = x + 10 * sc, ty = y + 18 * sc, tw = 26 * sc, th = 9.5 * sc;
    for (let py = 1.6; py < th; py += 2.2) for (let px = 1.6; px < tw; px += 2.2) {
      const rx = Math.min(px, tw - px), ry = Math.min(py, th - py), r = th / 2;
      if (rx < r && ry < r && Math.hypot(r - rx, r - ry) > r) continue;
      put(tx + px, ty + py, c, a * 0.8, 1.9);
    }
    for (let px = 5; px < tw - 5; px += 2.4) put(tx + px, ty + th / 2, WHITE, a * 0.85, 1.6);
  };

  /** Where a seat waits: round the window, a little outside it. */
  const seatAt = (s: number): [number, number] => {
    const a = (ORDER.indexOf(s) / SEATS) * Math.PI * 2 + 0.5;
    return [cx + Math.cos(a) * (ww / 2 + 46), cy + Math.sin(a) * (wh / 2 - 4) - 12];
  };
  /** Where someone's cursor is at time `t`: wandering over the window on its own slow path. */
  const wander = (ph: number, t: number): [number, number] => [
    cx + ww * (0.3 * Math.sin(t * 0.43 + ph) + 0.12 * Math.sin(t * 1.07 + ph * 2.3)) - 4,
    cy + wh * (0.26 * Math.sin(t * 0.61 + ph * 1.7) + 0.1 * Math.sin(t * 1.31 + ph * 0.7)) - 6,
  ];
  /** A click every few seconds: how far through its ring it is, or -1 between clicks. */
  const click = (ph: number, t: number) => { const p = ((t + ph * 3.1) % (3.4 + (ph % 1.3))) / 0.7; return p < 1 ? p : -1; };

  const ring = (x: number, y: number, r: number, c: Color, a: number, k = 18) => {
    for (let i = 0; i < k; i++) { const q = (i / k) * Math.PI * 2; put(x + Math.cos(q) * r, y + Math.sin(q) * r, c, a, 1.6); }
  };

  /** The shared page: a window of faint points, its bar, and the shapes of a page in it. */
  const page = (a: number) => {
    const l = cx - ww / 2, t = cy - wh / 2, r = cx + ww / 2, b = cy + wh / 2;
    line(l, t, r, t, 4, fg, a, 1.4); line(r, t, r, b, 4, fg, a, 1.4); line(r, b, l, b, 4, fg, a, 1.4); line(l, b, l, t, 4, fg, a, 1.4);
    line(l, t + 13, r, t + 13, 5, fg, a * 0.6, 1.3);
    for (let i = 0; i < 3; i++) put(l + 8 + i * 6, t + 6.5, fg, a * 1.4, 2.2);
    line(l + 14, t + 28, l + ww * 0.46, t + 28, 3, fg, a * 1.2, 1.8);
    line(l + 14, t + 38, l + ww * 0.36, t + 38, 3.4, fg, a * 0.8, 1.4);
    const bx = l + ww * 0.56, by = t + 24, bw = ww * 0.34, bh = wh * 0.42;
    line(bx, by, bx + bw, by, 4, fg, a * 0.8, 1.4); line(bx + bw, by, bx + bw, by + bh, 4, fg, a * 0.8, 1.4);
    line(bx + bw, by + bh, bx, by + bh, 4, fg, a * 0.8, 1.4); line(bx, by + bh, bx, by, 4, fg, a * 0.8, 1.4);
    for (let i = 0; i < 3; i++) line(l + 14, b - 34 + i * 9, l + ww * (0.42 - i * 0.07), b - 34 + i * 9, 3.6, fg, a * 0.6, 1.3);
  };

  /** Seat someone (or bring them back if they were leaving). */
  const join = (id: number, color: Color, link: SharePeer["link"]) => {
    const p = people.get(id);
    if (p) { p.dir = 1; p.link = link; return; }
    const taken = new Set([...people.values()].filter((q) => q.dir > 0).map((q) => q.seat));
    const seat = ORDER.find((s) => !taken.has(s));
    if (seat === undefined) return; // more people than seats: the sheet's list has them all
    people.set(id, { color, link, seat, t: 0, dir: 1, lp: 0, phase: 1.3 + seat * 2.17 });
  };
  const demoColors = DEMO.map((d) => cssColor(d.color));
  /** Where the demo is in its loop, and whether it runs (only before sharing, with no one here). */
  let demoT = 0, demo = !live && opts.view.peers.length === 0;
  const runDemo = (dt: number, snap: boolean) => {
    if (!demo) return;
    demoT = snap ? 6 : (demoT + dt) % LOOP_S;
    DEMO.forEach((d, i) => {
      const since = (demoT - d.at + LOOP_S) % LOOP_S, p = people.get(d.id);
      const here = since < d.stay;
      if (here && (!p || p.dir < 0)) join(d.id, demoColors[i]!, "connecting");
      else if (!here && p && p.dir > 0) p.dir = -1;
      // Each connects a moment after it arrives.
      if (here && p && p.link === "connecting" && since > 1.1) p.link = "direct";
    });
  };

  const frame = (dt: number, snap = opts.still) => {
    time += snap ? 0 : dt;
    runDemo(dt, snap);
    const k = snap ? 1 : Math.min(1, dt * 4);
    n = 0;

    // Dust, twinkling faintly behind it all.
    for (let i = 0; i < DUST; i++) {
      const tw = 0.5 + 0.5 * Math.sin(time * (0.6 + dust[i * 3 + 2]!) + i * 2.1);
      put(dust[i * 3]! * w, dust[i * 3 + 1]! * h, fg, 0.04 + 0.09 * tw * dust[i * 3 + 2]!, 1.3);
    }
    page(live ? 0.2 : 0.14);

    // Who has a seat, and whether anyone's link goes through a relay: one pass, no arrays.
    seatTaken.fill(0);
    let relayed = false;
    for (const p of people.values()) {
      if (p.dir > 0 && p.t > 0.3) seatTaken[p.seat] = 1;
      if (p.dir > 0 && p.link === "relay") relayed = true;
    }

    // The empty seats: ghost cursors, bobbing out of step, each fading as someone takes it.
    for (let s = 0; s < SEATS; s++) {
      const taken = seatTaken[s] === 1;
      seatAlpha[s]! += ((taken ? 0 : live ? 0.36 : 0.22) - seatAlpha[s]!) * k;
      const [x, y] = seatAt(s);
      cursor(x, y + Math.sin(time * 1.2 + s * 1.9) * 2, fg, seatAlpha[s]!, GHOST_SC, true);
    }

    // You: your cursor, wandering and clicking, a short trail behind.
    const [ux, uy] = wander(0.4, time);

    // The relay, while anyone's link goes through one.
    relayA += ((relayed ? 1 : 0) - relayA) * k;
    const mx = cx, my = cy - wh / 2 - 18;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = 5 / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
      put(mx + Math.cos(a) * r, my + Math.sin(a) * r, fg, relayA * 0.75, 1.7);
    }

    // Everyone else: flying in from a seat (or back out), the link running out to them.
    const linked: [number, number][] = [];
    for (const [id, p] of people) {
      p.t = snap ? (p.dir > 0 ? 1 : 0) : clamp(p.t + (p.dir * dt) / (p.dir > 0 ? 0.9 : 0.5));
      if (p.dir > 0 && p.t > 0.4) p.lp = snap ? 1 : Math.min(1, p.lp + dt / 0.7);
      if (p.dir < 0) p.lp = snap ? 0 : Math.max(0, p.lp - dt / 0.3);
      if (p.dir < 0 && p.t <= 0) { people.delete(id); continue; }
      const [sx, sy] = seatAt(p.seat), e = p.dir > 0 ? backOut(p.t) : p.t * p.t;
      const at = (tt: number): [number, number] => { const [qx, qy] = wander(p.phase, tt); return [sx + (qx - sx) * e, sy + (qy - sy) * e]; };
      const [px, py] = at(time);

      // The link, tip to tip: straight, or up through the relay.
      const via = p.link === "relay";
      const along = (u: number): [number, number] => {
        if (!via) return [ux + (px - ux) * u, uy + (py - uy) * u];
        return u < 0.5 ? [ux + (mx - ux) * u * 2, uy + (my - uy) * u * 2] : [mx + (px - mx) * (u - 0.5) * 2, my + (py - my) * (u - 0.5) * 2];
      };
      if (p.link === "connecting" || p.link === null) {
        for (let i = 0; i < 9; i++) {
          const u = (i / 9 + time * 0.12) % 1;
          if (u > p.lp) continue;
          const [x, y] = along(u);
          put(x, y, p.color, (0.22 + 0.2 * Math.sin(time * 5 + i * 1.7)) * p.t, 1.7);
        }
      } else {
        for (let i = 0; i < FLOW; i++) {
          const out = i % 2 === 0, u0 = (i / FLOW + time * (out ? 0.2 : -0.2) + 1) % 1, u = out ? u0 : 1 - u0;
          if (u > p.lp) continue;
          const [x, y] = along(u), bright = i % 7 === 0;
          put(x, y, bright ? fg : out ? me : p.color, (bright ? 0.6 : 0.32) * Math.sin(Math.PI * Math.min(1, u * 1.04)) * p.t + 0.04, bright ? 2.3 : 1.6);
        }
        if (p.dir > 0 && p.t > 0.9) linked.push([px, py]);
      }
      const a = Math.min(1, p.t * 1.6);
      if (!snap) for (let i = 1; i <= TRAIL; i++) { const [x, y] = at(time - i * 0.045); put(x, y, p.color, a * 0.3 * (1 - i / (TRAIL + 1)), 1.8); }
      const c = snap ? -1 : click(p.phase, time);
      if (c >= 0 && p.t > 0.9) ring(px, py, 3 + c * 13, p.color, (1 - c) * 0.55);
      cursor(px, py, p.color, 0.95 * a, THEM_SC * (c >= 0 && c < 0.25 ? 0.9 : 1));
    }
    // The people here link to each other too.
    for (let i = 0; i < linked.length; i++) for (let j = i + 1; j < linked.length; j++) {
      const [ax, ay] = linked[i]!, [bx, by] = linked[j]!;
      for (let q = 1; q < MESH; q++) put(ax + ((bx - ax) * q) / MESH, ay + ((by - ay) * q) / MESH, fg, 0.14, 1.3);
    }

    // Starting: a ring goes out from your cursor.
    if (pulse < 1) {
      pulse = snap ? 1 : Math.min(1, pulse + dt / 1.3);
      const e = 1 - (1 - pulse) ** 3;
      ring(ux, uy, 6 + e * ww * 0.7, me, (1 - pulse) * 0.8, PULSE);
    }
    // Your cursor on top: a trail, a click now and then.
    if (!snap) for (let i = 1; i <= TRAIL; i++) { const [x, y] = wander(0.4, time - i * 0.045); put(x, y, me, 0.32 * (1 - i / (TRAIL + 1)), 1.9); }
    const c = snap ? -1 : click(0.4, time);
    if (c >= 0) ring(ux, uy, 3 + c * 14, me, (1 - c) * 0.6);
    cursor(ux, uy, me, 1, ME_SC * (c >= 0 && c < 0.25 ? 0.9 : 1));

    geometry.setDrawRange(0, n);
    if (!w || !h) return;
    // Upload only the points written this frame, not the whole MAX-sized buffers.
    if (n) for (const a of attrList) { a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    renderer.render(scene, camera);
  };

  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    cx = w / 2; cy = h / 2 + 4;
    ww = Math.min(w * 0.5, 300); wh = Math.min(h * 0.58, 140);
    frame(0, true);
  };

  const update = (view: ShareView) => {
    me = cssColor(view.me);
    if (view.live && !live) pulse = 0;
    live = view.live;
    const byId = new Map(view.peers.map((p) => [p.id, p]));
    // The demo stops once it's real: live, or anyone here.
    demo = !live && view.peers.length === 0;
    for (const [id, p] of people) {
      if (id < 0 && demo) continue;
      const v = byId.get(id);
      p.dir = v ? 1 : -1;
      if (v) p.link = v.link;
    }
    for (const v of view.peers) if (!people.has(v.id)) join(v.id, cssColor(v.color), v.link);
    if (opts.still) frame(0, true);
    else loop.wake();
  };

  const loop = sceneLoop(container, (dt) => frame(dt), { still: opts.still });
  update(opts.view);
  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(container);

  return {
    update,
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
