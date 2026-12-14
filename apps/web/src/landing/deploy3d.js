// The deploy section's picture (scenes.js bDeploy), in 3D points, as one deploy: a pass of light
// crosses your app's window (build), a copy of it folds into a turning package (bundle), and the
// package flies along an arc and docks beside a host in the column on the right (ship), which
// flares with a ripple. The window and the hosts stay on screen throughout.
// Each pass goes to the next host: Vercel, Cloudflare, Railway, GitHub, a .zip. The list and the
// stage words under the scene light in step (scenes.js). Colours and blending come from the
// shared point material, so it reads like the other scenes.

/** One deploy, in seconds, and when each stage starts within it. */
export const DEPLOY_PERIOD = 6;
export const DEPLOY_STAGES = [0, 2.2, 3.2]; // build, bundle, ship

const HOST_X = 3.0, HOST_GAP = 0.74;

export const DEPLOY_VERT = `
  uniform float uTime, uDpr, uActive;
  attribute vec3 aFrom, aCube;
  attribute vec4 aInfo; // kind, host index, seed, tint
  varying float vAlpha, vTint, vGlow, vDanger;
  const float P = ${DEPLOY_PERIOD.toFixed(1)};
  vec3 host(float i) { return vec3(${HOST_X.toFixed(2)}, (2.0 - i) * ${HOST_GAP.toFixed(2)}, 0.0); }
  vec3 rotate(vec3 v, float a) {
    float c = cos(a), s = sin(a);
    v = vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
    float c2 = cos(0.55), s2 = sin(0.55);
    return vec3(v.x, v.y * c2 - v.z * s2, v.y * s2 + v.z * c2);
  }
  // Where the package is at ship progress s: from the middle, over an arc, into the active host.
  vec3 flight(float s) {
    vec3 a = vec3(0.35, 0.0, 0.0), b = host(uActive) - vec3(0.62, 0.0, 0.0);
    return mix(a, b, s) + vec3(0.0, sin(s * 3.14159) * 0.55, sin(s * 3.14159) * 0.9);
  }
  void main() {
    float kind = aInfo.x, idx = aInfo.y, seed = aInfo.z;
    float c = mod(uTime, P);
    float build = smoothstep(0.0, 1.3, c), bundle = smoothstep(2.2, 3.1, c), ship = smoothstep(3.2, 4.4, c), land = smoothstep(4.35, 4.9, c);
    float landGlow = smoothstep(4.3, 4.6, c) * (1.0 - smoothstep(5.3, 6.0, c));
    vec3 p = position; float a = 0.8, tint = aInfo.w, glow = 0.0, size = 1.0;
    float act = 1.0 - step(0.5, abs(idx - uActive));
    if (kind < 0.5) {
      // The app's window, always there; a pass of light crosses it while it builds.
      float x01 = (position.x + 3.3) / 2.2;
      float sweep = (1.0 - smoothstep(0.0, 0.18, abs(x01 - c / 1.6))) * (1.0 - step(1.9, c));
      tint = max(tint, sweep * 0.8); glow = sweep * 0.6;
      a = 0.62 + 0.3 * sweep;
    } else if (kind > 3.5) {
      // The package: a copy of the window folding into a box, flown out, docked, then gone.
      vec3 pkg = flight(ship) + rotate(aCube, uTime * 1.3) * mix(1.0, 0.6, ship);
      p = mix(position, pkg, bundle * bundle * (3.0 - 2.0 * bundle));
      a = 0.9 * step(0.001, bundle) * (1.0 - land);
      tint = max(tint, bundle * 0.35); size = 1.15;
    } else if (kind < 1.5) {
      // A host's tile and logo; the active one brightens, and flares as the package lands.
      p = host(idx) + vec3(position.xy, 0.0);
      a = 0.32 + act * 0.4 + act * landGlow * 0.3;
      tint = max(tint, act * 0.5); glow = act * landGlow;
      size = 1.0 + 0.25 * act * landGlow;
    } else if (kind < 2.5) {
      // The package's trail: the arc behind it, fading after it lands.
      float u = position.x;
      p = flight(u) + (vec3(fract(seed * 13.1), fract(seed * 7.7), fract(seed * 3.3)) - 0.5) * 0.05;
      a = 0.45 * step(u, ship) * step(0.001, ship) * (1.0 - smoothstep(4.6, 5.4, c)) * smoothstep(0.0, 0.15, ship - u + 0.15);
      tint = 1.0; glow = 0.6;
    } else {
      // The ripple round the host it lands on.
      float k = smoothstep(4.4, 5.8, c), ang = position.x * 6.2831853;
      p = host(uActive) + vec3(cos(ang), sin(ang), 0.0) * (0.36 + 0.22 * k);
      a = 0.6 * (1.0 - k) * step(4.4, c); tint = 1.0; glow = 0.5;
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
  const W = 2.2, H = 1.45, CX = -2.2, K = 0.42;
  const cube = () => {
    // A point on the package: mostly on its edges, the rest on its faces.
    const v = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1];
    const axes = rand() < 0.6 ? 2 : 1;
    const order = [0, 1, 2].sort(() => rand() - 0.5);
    for (let i = 0; i < axes; i++) v[order[i]] = v[order[i]] < 0 ? -1 : 1;
    return v.map((x) => x * K);
  };
  const app = (x, y, tint = 0) => {
    pts.push({ p: [CX + x, y, 0], from: [CX + x, y, 0], cube: [0, 0, 0], info: [0, 0, rand(), tint] });
    // Every other point of the window also has a twin that becomes the package.
    if (rand() < 0.5) pts.push({ p: [CX + x, y, 0], from: [CX + x, y, 0], cube: cube(), info: [4, 0, rand(), tint] });
  };
  for (let i = 0; i < 900; i++) { const [x, y] = onRoundRect(-W / 2, -H / 2, W, H, 0.12, rand()); app(x, y); }
  for (let i = 0; i < 160; i++) app(-W / 2 + rand() * W, H / 2 - 0.22, i % 4 === 0 ? 1 : 0);
  const fill = (x0, y0, w, h, n, tint = 0) => { for (let i = 0; i < n; i++) app(x0 + rand() * w, y0 - rand() * h, tint); };
  fill(-0.9, 0.36, 1.1, 0.12, 240); fill(-0.9, 0.16, 0.75, 0.04, 70); fill(-0.9, 0.02, 0.42, 0.12, 160, 1);
  [0, 1].forEach((c) => { const x = -0.9 + c * 0.92; for (let i = 0; i < 160; i++) { const [px, py] = onRoundRect(x, -0.62, 0.82, 0.44, 0.05, rand()); app(px, py); } fill(x + 0.08, -0.26, 0.4, 0.04, 30); });
  const other = (x, y, kind, idx = 0) => pts.push({ p: [x, y, 0], from: [x, y, 0], cube: [0, 0, 0], info: [kind, idx, rand(), 0] });
  targets.forEach((d, idx) => {
    for (let i = 0; i < 300; i++) { const [x, y] = onRoundRect(-0.29, -0.29, 0.58, 0.58, 0.1, rand()); other(x, y, 1, idx); }
    sample(d, 0.55).forEach((q) => other(q.x * 0.34, -q.y * 0.34, 1, idx));
  });
  for (let i = 0; i < 420; i++) other(rand(), 0, 2);
  for (let i = 0; i < 260; i++) other(rand(), 0, 3);
  return pts;
}
