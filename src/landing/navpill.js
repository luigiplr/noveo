// The nav's active pill in points (scenes.js bNav): a pill's outline and a little dust inside it,
// laid over the link for the section in view. When the section changes, the pill glides to its
// new link (scenes.js eases the rectangle); with no section in view it fades. The links' own
// background stands in without WebGL.

export const NAV_VERT = `
  uniform float uTime, uDpr, uOn;
  uniform vec4 uRect; // x, y, w, h in CSS px
  attribute vec4 aInfo; // kind (0 outline, 1 dust), u along the outline, seed, inset
  varying float vAlpha, vTint, vGlow, vDanger;
  // A point at u (0..1) along a pill's outline.
  vec2 onPill(float u, vec4 r) {
    float rad = r.w * 0.5, straight = max(0.0, r.z - 2.0 * rad), arc = 3.14159 * rad;
    float per = 2.0 * straight + 2.0 * arc, d = u * per;
    vec2 c1 = vec2(r.x + rad, r.y + rad), c2 = vec2(r.x + r.z - rad, r.y + rad);
    if (d < straight) return vec2(c1.x + d, r.y);
    d -= straight;
    if (d < arc) { float a = -1.5708 + d / rad; return c2 + vec2(cos(a), sin(a)) * rad; }
    d -= arc;
    if (d < straight) return vec2(c2.x - d, r.y + r.w);
    d -= straight;
    float a = 1.5708 + d / rad; return c1 + vec2(cos(a), sin(a)) * rad;
  }
  void main() {
    float kind = aInfo.x, u = aInfo.y, seed = aInfo.z;
    vec2 p;
    float a;
    if (kind < 0.5) {
      // The outline drifts slowly round the pill, a little loose.
      p = onPill(fract(u + uTime * 0.02), uRect) + vec2(sin(uTime * 1.3 + seed * 40.0), cos(uTime * 1.1 + seed * 30.0)) * 0.6;
      a = 0.55 + 0.35 * sin(uTime * 2.0 + seed * 50.0);
    } else {
      // Dust inside, drifting.
      vec2 q = vec2(fract(u + uTime * 0.015 * (seed - 0.5)), fract(aInfo.w + sin(uTime * 0.7 + seed * 20.0) * 0.08));
      p = uRect.xy + vec2(uRect.w * 0.5, 4.0) + q * vec2(max(1.0, uRect.z - uRect.w), uRect.w - 8.0);
      a = 0.25 * (0.5 + 0.5 * sin(uTime * 1.7 + seed * 70.0));
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = uDpr * (kind < 0.5 ? 1.3 : 1.1);
    vAlpha = a * uOn; vTint = step(0.82, seed); vGlow = vTint * 0.6; vDanger = 0.0;
  }`;

/** The pill's points: its outline, and dust inside. */
export function navPoints(rand) {
  const pts = [];
  for (let i = 0; i < 420; i++) pts.push([0, rand(), rand(), 0]);
  for (let i = 0; i < 90; i++) pts.push([1, rand(), rand(), rand()]);
  return pts;
}
