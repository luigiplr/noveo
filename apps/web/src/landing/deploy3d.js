// The deploy section's picture (scenes.js bDeploy), in 3D points, as one deploy: a pass of light
// crosses your app's window (build), a copy of it folds into a turning package (bundle), and the
// package flies along an arc into one of the hosts (ship), which flares with a ripple and stays lit.
// The window and the hosts stay on screen throughout.
// Each pass goes to the next host: Vercel, Cloudflare, Railway, GitHub, a .zip, in the order of
// the list beside it (Landing.tsx, data-cycle="bDeploy"), which lights in step. Wide, the hosts
// stand in a column right of the window; narrow (uRow 1), in a row under it. Colours and blending
// come from the shared point material, so it reads like the other scenes.

/** One deploy, in seconds. */
export const DEPLOY_PERIOD = 6;
/** A still moment for reduced motion: the package arriving at the first host. */
export const DEPLOY_STILL = 4.1;

// The window's size, centred on 0 in its points; where it and the hosts sit is the shader's.
const W = 2.6, H = 1.7;
const f = (x) => x.toFixed(2);

/** The point the camera looks at and the size the picture needs, wide (row 0) or narrow (row 1). */
export const deployFrame = (row) => (row ? { cx: 0, cy: 0.0, w: 4.5, h: 4.4 } : { cx: -0.1, cy: 0, w: 5.6, h: 3.8 });

export const DEPLOY_VERT = `
  uniform float uTime, uDpr, uActive, uRow;
  attribute vec3 aCube;
  attribute vec4 aInfo; // kind, host index, seed, tint
  varying float vAlpha, vTint, vGlow, vDanger;
  const float P = ${DEPLOY_PERIOD.toFixed(1)};
  vec3 win() { return mix(vec3(-1.6, 0.0, 0.0), vec3(0.0, 1.2, 0.0), uRow); }
  vec3 host(float i) { return mix(vec3(2.1, (2.0 - i) * 0.78, 0.0), vec3((i - 2.0) * 0.92, -1.85, 0.0), uRow); }
  vec3 rotate(vec3 v, float a) {
    float c = cos(a), s = sin(a);
    v = vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
    float c2 = cos(0.55), s2 = sin(0.55);
    return vec3(v.x, v.y * c2 - v.z * s2, v.y * s2 + v.z * c2);
  }
  // Where the package is at ship progress s: from beside the window, over an arc, into the host.
  vec3 flight(float s) {
    vec3 a = mix(vec3(0.35, 0.0, 0.0), vec3(0.0, -0.6, 0.0), uRow), b = host(uActive);
    float k = sin(s * 3.14159);
    return mix(a, b, s) + mix(vec3(0.0, 0.4, 0.7), vec3(0.0, 0.0, 0.7), uRow) * k;
  }
  void main() {
    float kind = aInfo.x, idx = aInfo.y, seed = aInfo.z;
    float c = mod(uTime, P);
    float bundle = smoothstep(2.2, 3.1, c), ship = smoothstep(3.2, 4.4, c), land = smoothstep(4.2, 4.5, c);
    float landed = smoothstep(4.3, 4.6, c), flare = landed * (1.0 - smoothstep(4.8, 5.8, c));
    vec3 p = position; float a = 0.8, tint = aInfo.w, glow = 0.0, size = 1.0;
    float act = 1.0 - step(0.5, abs(idx - uActive));
    if (kind < 0.5) {
      // The app's window, always there; a pass of light crosses it while it builds.
      float x01 = (position.x + ${f(W / 2)}) / ${f(W)};
      float sweep = (1.0 - smoothstep(0.0, 0.16, abs(x01 - (c - 0.2) / 1.5))) * (1.0 - step(1.9, c));
      p = win() + position;
      tint = max(tint, sweep * 0.85); glow = sweep * 0.6;
      a = 0.6 + 0.32 * sweep;
    } else if (kind > 3.5) {
      // The package: a copy of the window folding into a box, flown out and into the host, then gone.
      vec3 pkg = flight(ship) + rotate(aCube, uTime * 1.3) * mix(1.0, 0.4, ship) * (1.0 - 0.8 * land);
      float e = bundle * bundle * (3.0 - 2.0 * bundle);
      p = mix(win() + position, pkg, e);
      a = 0.9 * step(0.001, bundle) * (1.0 - land);
      tint = max(tint, bundle * 0.4); size = 1.15;
    } else if (kind < 1.5) {
      // A host's tile and mark; the one this deploy goes to is lit, and flares as the package lands.
      p = host(idx) + vec3(position.xy, 0.0);
      a = 0.11 + act * (0.45 + 0.3 * landed);
      tint = max(tint, act * (0.45 + 0.45 * landed)); glow = act * flare;
      size = 1.0 + 0.3 * act * flare;
    } else if (kind < 2.5) {
      // The package's trail: the arc behind it, fading once it lands.
      float u = position.x;
      p = flight(u) + (vec3(fract(seed * 13.1), fract(seed * 7.7), fract(seed * 3.3)) - 0.5) * 0.05;
      a = 0.45 * step(u, ship) * step(0.001, ship) * (1.0 - smoothstep(4.5, 5.6, c)) * smoothstep(0.0, 0.15, ship - u + 0.15);
      tint = 1.0; glow = 0.6;
    } else {
      // The ripple round the host it lands in.
      float k = smoothstep(4.35, 5.7, c), ang = position.x * 6.2831853;
      p = host(uActive) + vec3(cos(ang), sin(ang), 0.0) * (0.34 + 0.26 * k);
      a = 0.6 * (1.0 - k) * step(4.35, c); tint = 1.0; glow = 0.5;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uDpr * size * clamp(16.0 / -mv.z, 1.0, 3.0);
    vAlpha = a; vTint = tint; vGlow = glow; vDanger = 0.0;
  }`;

/**
 * The scene's points. `sample(d, keep)` returns a 24-unit icon's ink as points in a unit box
 * centred on 0 (y down); `onRoundRect(x, y, w, h, r, u)` a point on a rounded rect's edge.
 */
export function deployPoints(targets, sample, onRoundRect, rand) {
  const pts = [];
  const K = 0.34;
  const cube = () => {
    // A point on the package: mostly on its edges, the rest on its faces.
    const v = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1];
    const axes = rand() < 0.6 ? 2 : 1;
    const order = [0, 1, 2].sort(() => rand() - 0.5);
    for (let i = 0; i < axes; i++) v[order[i]] = v[order[i]] < 0 ? -1 : 1;
    return v.map((x) => x * K);
  };
  const app = (x, y, tint = 0) => {
    pts.push({ p: [x, y, 0], cube: [0, 0, 0], info: [0, 0, rand(), tint] });
    // Every other point of the window also has a twin that becomes the package.
    if (rand() < 0.5) pts.push({ p: [x, y, 0], cube: cube(), info: [4, 0, rand(), tint] });
  };
  // Your app: a window with a title bar, a heading, a line, a button and two cards.
  for (let i = 0; i < 1000; i++) { const [x, y] = onRoundRect(-W / 2, -H / 2, W, H, 0.13, rand()); app(x, y); }
  for (let i = 0; i < 180; i++) app(-W / 2 + rand() * W, H / 2 - 0.24);
  for (let d = 0; d < 3; d++) for (let i = 0; i < 12; i++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.035; app(-W / 2 + 0.16 + d * 0.11 + Math.cos(a) * r, H / 2 - 0.12 + Math.sin(a) * r, d === 0 ? 1 : 0); }
  const fill = (x0, y0, w, h, n, tint = 0) => { for (let i = 0; i < n; i++) app(x0 + rand() * w, y0 - rand() * h, tint); };
  const L = -W / 2 + 0.2;
  fill(L, 0.4, 1.3, 0.13, 280); fill(L, 0.18, 0.9, 0.045, 80); fill(L, 0.04, 0.48, 0.13, 180, 1);
  [0, 1].forEach((c) => { const x = L + c * 1.13; for (let i = 0; i < 190; i++) { const [px, py] = onRoundRect(x, -0.7, 1.0, 0.5, 0.05, rand()); app(px, py); } fill(x + 0.1, -0.3, 0.5, 0.045, 36); });
  const other = (x, y, kind, idx = 0) => pts.push({ p: [x, y, 0], cube: [0, 0, 0], info: [kind, idx, rand(), 0] });
  targets.forEach((d, idx) => {
    for (let i = 0; i < 300; i++) { const [x, y] = onRoundRect(-0.29, -0.29, 0.58, 0.58, 0.12, rand()); other(x, y, 1, idx); }
    sample(d, 0.6).forEach((q) => other(q.x * 0.32, -q.y * 0.32, 1, idx));
  });
  for (let i = 0; i < 420; i++) other(rand(), 0, 2);
  for (let i = 0; i < 260; i++) other(rand(), 0, 3);
  return pts;
}
