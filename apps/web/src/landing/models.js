// "Use the AI you already pay for" (scenes.js bModels), in points: Noveo's mark in the middle and
// the six providers' tiles in a ring round it, each bobbing a little on its own. One provider at a
// time is lit: its tile brightens, grows a touch and sends out ripples, and two streams run
// between it and the mark's dot, the prompt going out in accent and the reply coming back in ink.
// The light hands over from one tile to the next with a short crossfade.

export const MODELS_SWAP = 0.7;
export const MODELS_EVERY = 2.6;

export const MODELS_VERT = `
  uniform float uTime, uDpr, uSlot, uPrev, uSwap, uIn, uTile;
  uniform vec2 uC, uR, uDot;
  attribute vec4 aInfo; // kind, slot, seed, u (where along an outline or a stream's guide)
  varying float vAlpha, vTint, vGlow, vDanger;
  const float PI = 3.14159265;
  float lit(float i) {
    float e = smoothstep(0.0, 1.0, uSwap);
    if (abs(i - uSlot) < 0.5) return e;
    if (abs(i - uPrev) < 0.5) return 1.0 - e;
    return 0.0;
  }
  vec2 tileAt(float i) {
    float a = -PI / 2.0 + i * PI / 3.0;
    vec2 bob = vec2(sin(uTime * 0.5 + i * 1.7), cos(uTime * 0.42 + i * 2.3)) * 2.5;
    return uC + vec2(cos(a) * uR.x, sin(a) * uR.y) + bob;
  }
  vec2 bez(vec2 a, vec2 c, vec2 b, float t) { return mix(mix(a, c, t), mix(c, b, t), t); }
  void main() {
    float kind = aInfo.x, slot = aInfo.y, ph = aInfo.z, u = aInfo.w;
    vec2 p = position.xy;
    float a = 0.0, s = 1.6, tint = 0.0, glow = 0.0;
    // In: every point gathers from a scatter of its own as the scene comes into view.
    float st0 = fract(ph * 3.3) * 0.5, g = smoothstep(st0, st0 + 0.5, uIn);
    vec2 sc = vec2(sin(ph * 91.0), cos(ph * 53.0)) * (40.0 + 60.0 * fract(ph * 7.1)) * (1.0 - g) * (1.0 - g);
    vec2 wob = vec2(sin(uTime * 1.1 + ph * 40.0), cos(uTime * 0.9 + ph * 30.0)) * 0.3;
    if (kind < 0.5) {
      // The mark's arch.
      p += wob + sc; a = 0.88 * g;
    } else if (kind < 1.5) {
      // Its dot, breathing; u > 0 is the faint halo round it.
      float br = 0.5 + 0.5 * sin(uTime * 1.6);
      p += wob + sc + (p - uDot) * br * 0.06;
      tint = 1.0;
      if (u > 0.5) { a = (0.16 + 0.12 * br) * g; s = 1.3; }
      else { a = (0.85 + 0.15 * br) * g; s = 1.7 + 0.3 * br; }
    } else if (kind < 2.5) {
      // Dust drifting behind.
      p += vec2(sin(uTime * 0.3 + ph * 6.28), cos(uTime * 0.25 + ph * 5.0)) * 7.0;
      a = 0.1 * g; s = 1.15;
    } else if (kind < 5.5) {
      // A tile's outline (3), its logo (4), a ripple off the lit tile (5); all relative to its centre.
      float on = lit(slot), k = 1.0 + 0.08 * on;
      vec2 c = tileAt(slot);
      if (kind < 3.5) {
        float band = fract(u - uTime * 0.28);
        float hl = exp(-pow(min(band, 1.0 - band) * 7.0, 2.0)) * on;
        a = 0.42 + 0.4 * on + 0.18 * hl; tint = on; s = 1.5 + 0.5 * hl;
      } else if (kind < 4.5) {
        a = 0.62 + 0.38 * on; tint = on * 0.55; s = 1.45 + 0.25 * on;
      } else {
        float r = fract(uTime * 0.7 + u);
        k *= 1.0 + 0.45 * r;
        a = on * (1.0 - r) * (1.0 - r) * 0.7; tint = 1.0; s = 1.4;
      }
      p = c + p * k + wob + sc; a *= g;
    } else {
      // Streams between the mark's dot and a tile: 6 the prompt going out, 7 the reply coming
      // back on the other side, 8 and 9 their faint guides.
      float on = lit(slot);
      vec2 c = tileAt(slot), d = c - uDot, dir = normalize(d), n = vec2(-dir.y, dir.x);
      vec2 T = c - dir * uTile * 0.62, D = uDot + dir * 6.0;
      float len = length(T - D), back = mod(kind, 2.0);
      vec2 ctl = (D + T) * 0.5 + n * len * (back > 0.5 ? -0.22 : 0.22);
      if (kind < 7.5) {
        float tt = fract(uTime * (0.42 + 0.03 * fract(ph * 17.3)) + ph);
        float t = back > 0.5 ? 1.0 - tt : tt;
        p = bez(D, ctl, T, t) + n * (fract(ph * 13.7) - 0.5) * 7.0 * sin(PI * t);
        float fade = smoothstep(0.0, 0.1, tt) * (1.0 - smoothstep(0.86, 1.0, tt));
        a = on * fade * (back > 0.5 ? 0.8 : 1.0); tint = 1.0 - back;
        s = 1.5 + 0.7 * sin(PI * t);
      } else {
        p = bez(D, ctl, T, u); a = on * 0.22; tint = 1.0 - back; s = 1.2;
      }
      a *= g;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = a > 0.002 ? s * uDpr : 0.0;
    vAlpha = a; vTint = tint; vGlow = glow; vDanger = 0.0;
  }`;

/**
 * The scene's points for a `w`×`h` canvas (CSS px, y down), and the uniforms placing the ring.
 * `logos`: the six providers' 24-unit paths. `grid(d, size, step)` samples a path's ink on an even
 * grid `step` px apart, `size` px across, centred on 0; `onRoundRect(x, y, w, h, r, t)` is a point
 * on a rounded box.
 */
export function modelsPoints(w, h, logos, grid, onRoundRect, rand) {
  const pts = [], put = (x, y, kind, slot = 0, u = 0) => pts.push({ x, y, info: [kind, slot, rand(), u] });
  const m = Math.min(w, h), narrow = w < 520;
  const cx = w / 2, cy = h / 2;
  // The mark on its 64 grid (public/noveo-badge.svg): stems at x 14 and 42 from y 52 up to 30, an
  // arch about (28, 30), the dot at (52, 16). Drawn as even lanes across the stroke, each sampled
  // along its own length, so it reads as one clean stroke.
  const size = m * (narrow ? 0.36 : 0.34), k = size / 64;
  const ox = cx - 35 * k, oy = cy - 33 * k;
  const step = 2.1, width = 5.6 * k, lanes = Math.max(3, Math.round(width / 2.2));
  for (let l = 0; l < lanes; l++) {
    const o = (l / (lanes - 1) - 0.5) * 5.6, r = 14 - o, L = 44 + Math.PI * r, n = Math.round((L * k) / step);
    for (let i = 0; i < n; i++) {
      const d = ((i + (l % 2) * 0.5) / n) * L;
      let x, y;
      if (d < 22) { x = 28 - r; y = 52 - d; }
      else if (d < 22 + Math.PI * r) { const a = Math.PI - (d - 22) / r; x = 28 + Math.cos(a) * r; y = 30 - Math.sin(a) * r; }
      else { x = 28 + r; y = 30 + (d - 22 - Math.PI * r); }
      put(ox + x * k, oy + y * k, 0);
    }
  }
  // The dot: a sunflower disc, evenly filled, and a faint halo round it.
  const dot = [ox + 52 * k, oy + 16 * k], dr = 5 * k, nd = Math.round((Math.PI * dr * dr) / 3.4);
  for (let i = 0; i < nd; i++) { const r = Math.sqrt((i + 0.5) / nd) * dr, a = i * 2.39996; put(dot[0] + Math.cos(a) * r, dot[1] + Math.sin(a) * r, 1); }
  for (let i = 0; i < 36; i++) { const r = dr * (1.3 + rand() * 0.9), a = rand() * Math.PI * 2; put(dot[0] + Math.cos(a) * r, dot[1] + Math.sin(a) * r, 1, 0, 1); }
  // The ring: wide on a wide canvas, rounder on a phone.
  const R = [Math.min(w * (narrow ? 0.38 : 0.4), m * 0.6), Math.min(h * 0.36, m * 0.4)];
  const tile = Math.min(m * (narrow ? 0.17 : 0.14), 64), tr = tile * 0.26;
  const per = 2 * (tile - 2 * tr) * 2 + 2 * Math.PI * tr, no = Math.round(per / 2.6);
  logos.forEach((d, i) => {
    for (let j = 0; j < no; j++) { const u = j / no, [x, y] = onRoundRect(-tile / 2, -tile / 2, tile, tile, tr, u); put(x, y, 3, i, u); }
    for (let j = 0; j < no; j += 2) { const [x, y] = onRoundRect(-tile / 2, -tile / 2, tile, tile, tr, j / no); put(x, y, 5, i, 0); }
    grid(d, tile * 0.52, 1.35).forEach((p) => put(p.x, p.y, 4, i));
    // The streams: most points in packets, a few spread between them.
    for (const kind of [6, 7]) {
      for (let j = 0; j < 90; j++) {
        const q = pts.length;
        put(0, 0, kind, i);
        if (rand() < 0.65) pts[q].info[2] = (Math.floor(rand() * 5) + rand() * 0.22) / 5;
      }
      for (let j = 0; j < 36; j++) put(0, 0, kind + 2, i, (j + 0.5) / 36);
    }
  });
  for (let i = 0, n = Math.round((w * h) / 3600); i < n; i++) put(rand() * w, rand() * h, 2);
  return { pts, uniforms: { c: [cx, cy], r: R, dot, tile } };
}
