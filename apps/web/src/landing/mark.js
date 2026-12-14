// Noveo's mark in the nav (scenes.js bMark), in points: the arch (public/noveo-badge.svg's
// path) as a drifting stroke, the dot as a glowing cluster that breathes. The SVG mark under the
// canvas is what shows without WebGL.

export const MARK_VERT = `
  uniform float uTime, uDpr;
  attribute vec4 aInfo; // tint, seed
  varying float vAlpha, vTint, vGlow, vDanger;
  void main() {
    float tint = aInfo.x, seed = aInfo.y;
    vec3 p = position;
    p.xy += vec2(sin(uTime * 1.1 + seed * 40.0), cos(uTime * 0.9 + seed * 30.0)) * 0.35;
    float breathe = 0.5 + 0.5 * sin(uTime * 1.6);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uDpr * (tint > 0.5 ? 1.5 + 0.4 * breathe : 1.25);
    vAlpha = tint > 0.5 ? 0.75 + 0.25 * breathe : 0.9;
    vTint = tint; vGlow = tint * breathe; vDanger = 0.0;
  }`;

/** The mark's points for a `w`×`h` canvas (CSS px, y down), centred and fitted. */
export function markPoints(w, h, rand) {
  const s = Math.min(w, h) / 50, ox = (w - 46 * s) / 2 - 10 * s, oy = (h - 47 * s) / 2 - 8 * s;
  const pts = [], put = (x, y, tint) => pts.push({ x: ox + x * s, y: oy + y * s, tint });
  const jit = () => (rand() - 0.5) * 5.4;
  for (let i = 0; i < 520; i++) {
    const u = rand() * (22 + Math.PI * 14 + 22);
    let x, y;
    if (u < 22) { x = 14; y = 52 - u; }
    else if (u < 22 + Math.PI * 14) { const a = Math.PI - (u - 22) / 14; x = 28 + Math.cos(a) * 14; y = 30 - Math.sin(a) * 14; }
    else { x = 42; y = 30 + (u - 22 - Math.PI * 14); }
    const n = jit(); put(x + (u < 22 || u > 22 + Math.PI * 14 ? n : 0), y + (u >= 22 && u <= 22 + Math.PI * 14 ? n : 0), 0);
  }
  for (let i = 0; i < 140; i++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 5; put(52 + Math.cos(a) * r, 16 + Math.sin(a) * r, 1); }
  return pts;
}
