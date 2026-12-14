// The band under the hero (scenes.js bBand), in points: a browser window holding the stack a
// project can be, one after another. Each mark dissolves and the next gathers in its place, and
// the stack's mark beside it lights in step (pointing at one brings it).

export const BAND_VERT = `
  uniform float uTime, uDpr, uSlot, uPrev, uSwap, uIn;
  attribute vec4 aInfo; // kind (0 window, 1 a stack's mark), slot, seed
  varying float vAlpha, vTint, vGlow, vDanger;
  void main() {
    float kind = aInfo.x, slot = aInfo.y, ph = aInfo.z;
    vec2 p = position.xy;
    vec2 wob = vec2(sin(uTime * 1.1 + ph * 40.0), cos(uTime * 0.9 + ph * 30.0)) * 0.6;
    // In: every point gathers from a scatter of its own as the band comes into view.
    float st0 = fract(ph * 3.3) * 0.5, g = smoothstep(st0, st0 + 0.5, uIn);
    vec2 sc = vec2(sin(ph * 91.0), cos(ph * 53.0)) * (40.0 + 60.0 * fract(ph * 7.1)) * (1.0 - g) * (1.0 - g);
    float a = 0.0, s = 1.4, tint = 0.0, glow = 0.0;
    if (kind < 0.5) {
      p += wob * 0.5 + sc; a = 0.5 * g; s = 1.25;
    } else {
      // The mark going dissolves, its points drifting apart each in its own moment; the next gathers.
      float st = fract(ph * 13.7) * 0.25;
      float goOut = smoothstep(st, st + 0.45, uSwap), comeIn = smoothstep(0.3 + st, 0.75 + st, uSwap);
      vec2 drift = normalize(vec2(sin(ph * 91.0), -0.5 - 0.6 * abs(cos(ph * 37.0)))) * (16.0 + 34.0 * fract(ph * 7.1));
      float shown = 0.0; vec2 off = vec2(0.0);
      if (abs(slot - uSlot) < 0.5) { shown = comeIn; off = vec2(-drift.x, -drift.y) * (1.0 - comeIn) * (1.0 - comeIn); }
      else if (abs(slot - uPrev) < 0.5) { shown = 1.0 - goOut; off = drift * goOut * goOut; }
      p += off + wob + sc;
      float w = 0.5 + 0.5 * sin(uTime * 1.7 - (p.x * 0.04 + p.y * 0.03));
      a = 0.9 * shown * g; s = 1.6; tint = pow(w, 6.0); glow = tint * 0.6;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = a > 0.002 ? s * uDpr : 0.0;
    vAlpha = a; vTint = tint; vGlow = glow; vDanger = 0.0;
  }`;

/**
 * The band's points for a `w`×`h` canvas (CSS px, y down): the window's frame, each mark in
 * `marks` (24-unit paths) at the window's centre. `sample(d, keep)` samples a
 * path to unit-sized points about 0; `onRoundRect(x, y, w, h, r, t)` is a point on a rounded box.
 */
export function bandPoints(w, h, marks, sample, onRoundRect, rand) {
  const pts = [], put = (x, y, kind, slot = -1) => pts.push({ x, y, info: [kind, slot, rand(), 0] });
  const W = Math.min(w * 0.82, (h - 24) / 0.62), H = W * 0.62, x0 = (w - W) / 2, y0 = (h - H) / 2;
  // The window: its frame, the tab bar's line (each evenly spaced, a little jitter), three dots.
  const n = Math.round((2 * (W + H)) / 2.4);
  for (let i = 0; i < n; i++) { const [x, y] = onRoundRect(x0, y0, W, H, 12, (i + rand() * 0.4) / n); put(x, y, 0); }
  const bar = y0 + H * 0.15, nb = Math.round(W / 2.8);
  for (let i = 0; i < nb; i++) put(x0 + ((i + rand() * 0.4) / nb) * W, bar, 0);
  [0, 1, 2].forEach((k) => { for (let i = 0; i < 16; i++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 3.2; put(x0 + 16 + k * 13 + Math.cos(a) * r, y0 + H * 0.075 + Math.sin(a) * r, 0); } });
  // Each stack's mark, in the window's body.
  const size = Math.min(H * 0.5, W * 0.4), cx = x0 + W / 2, cy = bar + (y0 + H - bar) / 2;
  marks.forEach((d, k) => sample(d, 0.35).forEach((p) => put(cx + p.x * size, cy + p.y * size, 1, k)));
  return { pts };
}
