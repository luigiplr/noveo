// The earth every point picture draws (the landing's privacy and wall scenes, Network, Sites): a
// Fibonacci sphere whose land, from a few broad waves, is kept whole and drawn brighter, while
// the sea is thinned. The points come from earthPoints; EARTH_GLSL turns and tilts one on the GPU
// and says how it looks from the front, so every scene's earth moves and shades the same.

/** Points on the unit sphere as [x, y, z, land]: land 1 is kept whole, sea (0) thinned by `sea`. */
export function earthPoints(n: number, rand: () => number, sea = 0.45): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2, rr = Math.sqrt(1 - y * y), th = i * 2.39996;
    const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
    const lat = Math.asin(y), lon = Math.atan2(z, x);
    const landish = Math.sin(3 * lon + 1.3) * Math.cos(2.2 * lat) + 0.55 * Math.sin(5 * lon - 2 * lat + 0.7) + 0.3 * Math.cos(7 * lon + 3 * lat);
    const land = landish > 0.42 && Math.abs(lat) < 1.25;
    if (!land && rand() > sea) continue;
    out.push([x, y, z, land ? 1 : 0]);
  }
  return out;
}

/**
 * GLSL: `earthTurn(v, t)` turns a unit point about the earth's axis at time t and tilts it toward
 * the viewer; `earthLook(r, land)` gives (alpha, size, tint) for the turned point: the far side
 * faint and small, land bright, the sea a softer tint.
 */
export const EARTH_GLSL = /* glsl */ `
vec3 earthTurn(vec3 v, float t) {
  float ang = t * 0.22, cs = cos(ang), sn = sin(ang);
  vec3 r = vec3(v.x * cs + v.z * sn, v.y, -v.x * sn + v.z * cs);
  float k = 0.38;
  return vec3(r.x, r.y * cos(k) - r.z * sin(k), r.y * sin(k) + r.z * cos(k));
}
vec3 earthLook(vec3 r, float land) {
  float front = smoothstep(0.25, 1.0, r.z * 0.5 + 0.5);
  return vec3(mix(0.04, land > 0.5 ? 0.95 : 0.32, front), mix(0.7, 1.25, front), land > 0.5 ? 0.0 : 0.55);
}
`;
