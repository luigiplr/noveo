// The picture in the share sheet (ShareSheet.tsx), in the factory's points: you in the middle, a
// small lit globe of points turning slowly, a dotted orbit around you (a sheen runs round it, its
// back half passes behind you) with empty seats on it, ghost globes breathing, and the people here
// in those seats as globes of their own. Before sharing, soft ripples go out from you. Starting a
// session sends a ring out from you; someone joining flies in to a seat and a line of points
// runs out to them, flickering while it connects, then flowing both ways. A link through a TURN
// relay bends up through a small diamond above, and the people here link to each other faintly,
// as their browsers do. One THREE.Points draw call, its few hundred points written each frame; a
// renderer of its own, made when the sheet opens and let go when it closes. Imported only with it.
import { AdditiveBlending, BufferAttribute, BufferGeometry, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, WebGLRenderer, type Color } from "three";
import { sceneLoop } from "../sceneLoop";
import { cssColor, mulberry } from "../voidField";

export type SharePeer = { id: number; color: string; link: "direct" | "relay" | "connecting" | null };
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

const MAX = 1900;
const SEATS = 5;
const STEP = (Math.PI * 2) / SEATS;
/** Which seat the next person takes: spread round the orbit rather than side by side. */
const ORDER = [0, 2, 4, 1, 3];
const ORBIT = 150, PULSE = 84, YOU = 190, THEM = 72, GHOST = 26, FLOW = 26, MESH = 9, DUST = 70;
/** Your globe's radius, a person's, an empty seat's. */
const YOU_R = 21, THEM_R = 12, GHOST_R = 8;
/** Where the light comes from (up, left, toward the viewer): a globe's lit side leans to the foreground colour. */
const LIGHT = [-0.45, -0.6, 0.66] as const;

type Person = { color: Color; link: SharePeer["link"]; seat: number; t: number; dir: 1 | -1; lp: number };

/** Points spread evenly over a unit sphere (a Fibonacci lattice), a little jittered. */
function sphere(n: number, rand: () => number): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + rand() * 0.25;
    out[i * 3] = Math.cos(a) * r;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(a) * r;
  }
  return out;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const backOut = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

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
  const material = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { uDpr: { value: dpr } },
    transparent: true, depthTest: false, depthWrite: false, blending: opts.dark ? AdditiveBlending : NormalBlending,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);

  const rand = mulberry(0x5a4e);
  const youBall = sphere(YOU, rand), themBall = sphere(THEM, rand), ghostBall = sphere(GHOST, rand);
  const dust = Float32Array.from({ length: DUST * 3 }, () => rand());
  const fg = cssColor(opts.fg);
  const people = new Map<number, Person>();
  const seatAlpha = new Float32Array(SEATS);
  let me = cssColor(opts.view.me);
  let live = opts.view.live, pulse = 1, orbitA = live ? 1 : 0.6, relayA = 0;
  let base = -Math.PI / 2 + 0.45, time = 0;
  let w = 0, h = 0, cx = 0, cy = 0, rx = 0, ry = 0;
  let n = 0;

  const put = (x: number, y: number, c: Color, a: number, s: number, lit = 0) => {
    if (n >= MAX || a <= 0.004) return;
    pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = 0;
    col[n * 3] = c.r + (fg.r - c.r) * lit; col[n * 3 + 1] = c.g + (fg.g - c.g) * lit; col[n * 3 + 2] = c.b + (fg.b - c.b) * lit;
    alpha[n] = a; size[n] = s;
    n++;
  };
  /**
   * A globe of points at (x, y), turned by `spin` about a slightly tipped axis: the near side
   * brighter and larger, the lit side leaning to the foreground colour.
   */
  const globe = (ball: Float32Array, count: number, x: number, y: number, r: number, spin: number, c: Color, a: number, s: number, light = 0.45) => {
    const cs = Math.cos(spin), sn = Math.sin(spin), ct = Math.cos(0.38), st = Math.sin(0.38);
    for (let i = 0; i < count; i++) {
      const px = ball[i * 3], py = ball[i * 3 + 1], pz = ball[i * 3 + 2];
      const rx1 = px * cs + pz * sn, rz1 = -px * sn + pz * cs;
      const ry2 = py * ct - rz1 * st, rz2 = py * st + rz1 * ct;
      const near = (rz2 + 1) / 2, lit = Math.max(0, rx1 * LIGHT[0] + ry2 * LIGHT[1] + rz2 * LIGHT[2]);
      put(x + rx1 * r, y + ry2 * r, c, a * (0.22 + 0.78 * near), s * (0.65 + 0.5 * near), lit * lit * light);
    }
  };
  /** A point on the orbit, and how near it is (1 at the front, the bottom; 0 at the back). */
  const at = (a: number): [number, number, number] => [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, (Math.sin(a) + 1) / 2];
  /** The way from you to someone: straight, or up through the relay. */
  const along = (mx: number, my: number, px: number, py: number, u: number): [number, number] =>
    u < 0.5 ? [cx + (mx - cx) * u * 2, cy + (my - cy) * u * 2] : [mx + (px - mx) * (u - 0.5) * 2, my + (py - my) * (u - 0.5) * 2];

  const frame = (dt: number, snap = opts.still) => {
    time += snap ? 0 : dt;
    if (!snap) base += dt * 0.05;
    const k = snap ? 1 : Math.min(1, dt * 4);
    n = 0;

    // Dust, twinkling faintly behind it all.
    for (let i = 0; i < DUST; i++) {
      const tw = 0.5 + 0.5 * Math.sin(time * (0.6 + dust[i * 3 + 2]) + i * 2.1);
      put(dust[i * 3] * w, dust[i * 3 + 1] * h, fg, 0.05 + 0.1 * tw * dust[i * 3 + 2], 1.3);
    }

    // The orbit, brighter once live, its dots drifting round slowly; a sheen runs round it, and
    // the back half dims where it passes behind you.
    orbitA += ((live ? 1 : 0.6) - orbitA) * k;
    const head = time * 0.55;
    for (let i = 0; i < ORBIT; i++) {
      const a = (i / ORBIT) * Math.PI * 2 + base * 0.4;
      const [x, y, z] = at(a);
      const d = Math.atan2(Math.sin(a - head), Math.cos(a - head));
      const sheen = d < 0 ? Math.exp(-d * d * 3) : Math.exp(-d * d * 40);
      const behind = z < 0.5 && Math.abs(x - cx) < YOU_R * 1.15 && Math.abs(y - cy) < YOU_R * 1.15 ? 0.15 : 1;
      put(x, y, sheen > 0.3 ? me : fg, (0.1 + 0.2 * z + sheen * (live ? 0.55 : 0.3)) * orbitA * behind, 1.4 + 0.8 * z + sheen * 0.9);
    }

    // Not sharing yet: soft ripples go out from you, as if ready to call.
    if (!live && !snap) {
      for (let q = 0; q < 2; q++) {
        const ph = (time / 3.2 + q / 2) % 1, e = 1 - (1 - ph) ** 2, r = YOU_R + 6 + e * rx * 0.75;
        for (let i = 0; i < 56; i++) {
          const a = (i / 56) * Math.PI * 2;
          put(cx + Math.cos(a) * r, cy + Math.sin(a) * r * (ry / rx), me, (1 - ph) ** 2 * 0.3, 1.6);
        }
      }
    }

    // Starting: a ring goes out from you along the orbit's tilt.
    if (pulse < 1) {
      pulse = snap ? 1 : Math.min(1, pulse + dt / 1.3);
      const e = 1 - (1 - pulse) ** 3, r = 20 + e * rx * 1.2;
      for (let i = 0; i < PULSE; i++) {
        const a = (i / PULSE) * Math.PI * 2;
        put(cx + Math.cos(a) * r, cy + Math.sin(a) * r * (ry / rx), me, (1 - pulse) * 0.85, 2.2);
      }
    }

    // The empty seats, ghost globes breathing out of step, each fading as someone sits in it.
    for (let s = 0; s < SEATS; s++) {
      const [x, y, z] = at(base + s * STEP);
      const taken = [...people.values()].some((p) => p.seat === s && p.dir > 0 && p.t > 0.5);
      seatAlpha[s] += ((taken ? 0 : live ? 0.55 : 0.35) - seatAlpha[s]) * k;
      const br = 1 + 0.08 * Math.sin(time * 1.3 + s * 1.9);
      globe(ghostBall, GHOST, x, y, GHOST_R * (0.85 + 0.15 * z) * br, time * 0.3 + s, fg, seatAlpha[s] * (0.55 + 0.45 * z), 1.6, 0);
    }

    // The relay, while anyone's link goes through one.
    const relayed = [...people.values()].some((p) => p.dir > 0 && p.link === "relay");
    relayA += ((relayed ? 1 : 0) - relayA) * k;
    const mx = cx, my = cy - ry - 34;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = 6 / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
      put(mx + Math.cos(a) * r, my + Math.sin(a) * r, fg, relayA * 0.7, 1.7);
    }

    // Everyone else: flying in to a seat (or out of it), the link running out to them.
    const linked: [number, number][] = [];
    for (const [id, p] of people) {
      p.t = snap ? (p.dir > 0 ? 1 : 0) : clamp(p.t + (p.dir * dt) / (p.dir > 0 ? 0.9 : 0.5));
      if (p.dir > 0 && p.t > 0.4) p.lp = snap ? 1 : Math.min(1, p.lp + dt / 0.7);
      if (p.dir < 0) p.lp = snap ? 0 : Math.max(0, p.lp - dt / 0.3);
      if (p.dir < 0 && p.t <= 0) { people.delete(id); continue; }
      const [sx, sy, z] = at(base + p.seat * STEP);
      const fx = cx + (sx - cx) * 2.6, fy = cy + (sy - cy) * 2.6;
      const e = p.dir > 0 ? backOut(p.t) : p.t * p.t;
      const px = fx + (sx - fx) * e, py = fy + (sy - fy) * e;
      const sc = (0.82 + 0.18 * z) * Math.min(1, p.t * 1.3);

      const via = p.link === "relay";
      const lx = via ? mx : (cx + px) / 2, ly = via ? my : (cy + py) / 2;
      if (p.link === "connecting" || p.link === null) {
        for (let i = 0; i < 8; i++) {
          const u = (i / 8 + time * 0.12) % 1;
          if (u > p.lp) continue;
          const [x, y] = along(lx, ly, px, py, u);
          put(x, y, p.color, (0.25 + 0.2 * Math.sin(time * 5 + i * 1.7)) * p.t, 1.8);
        }
      } else {
        for (let i = 0; i < FLOW; i++) {
          // Half the points flow out to them, half back to you.
          const out = i % 2 === 0;
          const u0 = (i / FLOW + time * (out ? 0.2 : -0.2) + 1) % 1;
          const u = out ? u0 : 1 - u0;
          if (u > p.lp) continue;
          const [x, y] = along(lx, ly, px, py, u);
          const bright = i % 7 === 0;
          put(x, y, bright ? fg : p.color, (bright ? 0.75 : 0.45) * Math.sin(Math.PI * Math.min(1, u * 1.08)) * p.t + 0.05, bright ? 2.6 : 1.8);
        }
        if (p.dir > 0 && p.t > 0.9) linked.push([px, py]);
      }
      globe(themBall, THEM, px, py, THEM_R * sc, time * 0.5 + p.seat, p.color, 0.95 * Math.min(1, p.t * 1.6), 2.1);
    }
    // The people here link to each other too.
    for (let i = 0; i < linked.length; i++) for (let j = i + 1; j < linked.length; j++) {
      const [ax, ay] = linked[i], [bx, by] = linked[j];
      for (let q = 1; q < MESH; q++) put(ax + ((bx - ax) * q) / MESH, ay + ((by - ay) * q) / MESH, fg, 0.16, 1.4);
    }

    // You, a globe turning and breathing a little, on top.
    const b = snap ? 1 : 1 + Math.sin(time * 1.6) * 0.04;
    globe(youBall, YOU, cx, cy, YOU_R * b, 0.6 + time * 0.35, me, 1, 2.5);

    geometry.setDrawRange(0, n);
    for (const a of Object.values(attrs)) a.needsUpdate = true;
    if (w && h) renderer.render(scene, camera);
  };

  const resize = () => {
    const nw = container.clientWidth, nh = container.clientHeight;
    if (!nw || !nh || (nw === w && nh === h)) return;
    w = nw; h = nh;
    renderer.setSize(w, h, false);
    camera.right = w; camera.bottom = h;
    camera.updateProjectionMatrix();
    cx = w / 2; cy = h * 0.6;
    rx = Math.min(w * 0.36, 190); ry = Math.min(rx * 0.25, h * 0.24);
    frame(0, true);
  };

  const update = (view: ShareView) => {
    me = cssColor(view.me);
    if (view.live && !live) pulse = 0;
    live = view.live;
    const byId = new Map(view.peers.map((p) => [p.id, p]));
    for (const [id, p] of people) {
      const v = byId.get(id);
      p.dir = v ? 1 : -1;
      if (v) p.link = v.link;
    }
    for (const v of view.peers) {
      if (people.has(v.id)) continue;
      const taken = new Set([...people.values()].filter((q) => q.dir > 0).map((q) => q.seat));
      const seat = ORDER.find((s) => !taken.has(s));
      if (seat === undefined) continue; // more people than seats: the sheet's list has them all
      people.set(v.id, { color: cssColor(v.color), link: v.link, seat, t: 0, dir: 1, lp: 0 });
    }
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
