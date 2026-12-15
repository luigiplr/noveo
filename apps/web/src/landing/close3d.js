// The closing heading's picture (scenes.js bClose): "Build in" and a lit ending in points, laid
// over the page's own heading, the ending melting from one word to the next (CLOSE_WORDS) while
// "Build in" slides to keep the line centred. Each point has a place in the line before (position)
// and after (aB); scenes.js swaps them as the word turns. The padlock beside it stays put.

/** The endings, after "Build in". The page's own heading says the first. */
export const CLOSE_WORDS = ["private.", "your browser.", "minutes.", "one tab."];
/** Seconds each ending holds, and how long one takes to melt into the next. */
export const CLOSE_EVERY = 3.4;
export const CLOSE_SWAP = 1.2;

// kind: 0 ink, 1 lit (accent, glowing), 2 hidden (a spare point for a shorter line).
export const CLOSE_VERT = `
  uniform float uTime, uDpr, uMorph, uIn;
  attribute vec3 aB;
  attribute vec4 aInfo; // seed, kind before, kind after, delay
  varying float vAlpha, vTint, vGlow, vDanger;
  vec3 look(float kind, vec2 p) {
    if (kind > 1.5) return vec3(0.0);
    if (kind > 0.5) { float w = 0.5 + 0.5 * sin(uTime * 1.9 - (p.x * 0.05 + p.y * 0.03)); return vec3(0.95, 1.0, w * w); }
    return vec3(0.85, 0.0, 0.0);
  }
  void main() {
    float ph = aInfo.x;
    float e = smoothstep(fract(ph * 7.31) * 0.4, 0.6 + fract(ph * 7.31) * 0.4, uMorph);
    vec2 a = position.xy, b = aB.xy;
    vec2 dir = normalize(vec2(sin(ph * 91.0), cos(ph * 37.0)) + 0.001);
    vec2 p = mix(a, b, e) + dir * sin(e * 3.14159) * (10.0 + 26.0 * fract(ph * 3.7)) * min(1.0, length(b - a) / 8.0);
    // The first time it's seen: every point gathers in from a drift.
    float g = smoothstep(aInfo.w * 0.8, aInfo.w * 0.8 + 1.0, uIn);
    p = mix(p + dir * (60.0 + 140.0 * fract(ph * 5.3)), p, g);
    p += vec2(sin(uTime * 1.3 + ph * 40.0), cos(uTime * 1.1 + ph * 30.0)) * (0.5 + (1.0 - g) * 8.0);
    vec3 la = look(aInfo.y, p), lb = look(aInfo.z, p), l = mix(la, lb, e);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
    gl_PointSize = (l.y > 0.5 ? 1.45 : 1.0) * 1.6 * uDpr;
    vAlpha = l.x * mix(0.14, 1.0, g); vTint = l.y; vGlow = l.z * g; vDanger = 0.0;
  }`;
