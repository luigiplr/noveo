// The pane field's shaders (paneField.ts): the vertex shader blends each point from the last
// layout's target to the next one's, by the kind of point it is there; the fragment shader
// draws it round, in the theme's colours.

// Kinds of point, as the shader reads them (a target's w: kind, plus 0.5 for the accent).
// FALLEN: the mark come apart where a start failed (the failed state, over a mark box): still, the dot in red.
const FIELD = 0;
export const MARK = 1, TEXT = 2, UI = 3, CODEBAR = 4, CARET = 5, SCATTER = 6, DIFFMARK = 7, FALLEN = 8, METER = 9;
// A code point's diff, passed as its accent: a line the change adds (green) or removes (red).
export const ADDED = 0.5, REMOVED = 1.5;

export const VERT = /* glsl */ `
uniform float uTime;
uniform float uDpr;
uniform vec2 uHalf;
uniform float uMix;       // last layout (A) to next (B)
uniform float uBootP;     // how far the mark has formed
uniform float uMeter;     // the boot's progress bar, 0..1 (eased on the CPU)
uniform float uHeadA;     // how far each layout's code is typed, 0..1
uniform float uHeadB;
uniform vec2 uCaretA;
uniform vec2 uCaretB;
uniform float uBlink;
uniform vec2 uPointer;
uniform float uPointerOn;
uniform float uTextAlpha; // type's strength: as strong as the mark in either theme
uniform float uCalm;      // 1 while the agent works: the field nearly still, no stray blue
uniform float uSwap;      // a change to or from code, in place, line by line, never a flight: 1, or 2 from one file to the next
uniform vec3 uBar;        // code's bars: dot size (CSS px), strength of plain and accent tokens
uniform float uStir;      // 1 unless motion is reduced: the boot mark's sweep of light
uniform float uLight;     // 1 on the light theme: ink, so no stray specks, larger firmer points, less shimmer
attribute vec3 aStart;    // drifting home, half-viewport units (0..2 across), z: depth
attribute vec4 aSeed;     // x: phase, y: drift speed and morph delay, z: size, w: arc side
attribute vec4 aA;        // a target in the last layout: x, y (CSS px), z: when (a threshold or a typing order), w: kind (+0.5 accent, +0.25 added, +0.75 removed)
attribute vec4 aB;        // the same in the next
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vAdded;
varying float vDot;
varying float vGlow;

const float PI = 3.14159265;

vec2 wander(float t, float ph) {
  return vec2(sin(t + ph) + 0.5 * sin(1.7 * t + 2.0 * ph), cos(0.8 * t + 1.3 * ph) + 0.5 * cos(1.3 * t + ph));
}

// One layout's say for this point: where, how strong, how big, how blue, how red, how green, how firm (no pointer lean).
void place(vec4 T, float head, vec2 caret, vec2 drift, float depth, out vec2 p, out float a, out float s, out float tint, out float danger, out float added, out float firm, out float dt) {
  float kind = floor(T.w + 0.01);
  // The fraction: 0.5 accent; on code, 0.25 a line the change adds and 0.75 one it removes (git's green and red).
  float fr = T.w - kind;
  float acc = step(0.375, fr) * step(fr, 0.625);
  float add = step(0.125, fr) * step(fr, 0.375);
  float del = step(0.625, fr);
  added = 0.0;
  vec2 shim = vec2(sin(uTime * 1.3 + aSeed.x * 7.0), cos(uTime * 1.1 + aSeed.x * 5.0));
  // On light the drifting field is not drawn: grey specks on a pale ground read as dirt. Points fade in as they arrive.
  p = drift; a = (0.07 + 0.2 * depth) * (1.0 - uLight); s = (0.9 + 1.2 * aSeed.z) * mix(0.75, 1.0, depth);
  shim *= 1.0 - 0.7 * uLight;
  tint = step(0.95, fract(aSeed.x * 5.3)) * 0.8 * (1.0 - uCalm); danger = 0.0; firm = 0.0; dt = 0.0;
  if (kind == ${MARK}.0) {
    // The dot's points carry 2 on their threshold.
    float isDot = step(1.5, T.z);
    float c = smoothstep(T.z - 2.0 * isDot - 0.16, T.z - 2.0 * isDot + 0.02, uBootP);
    c = c * c * (3.0 - 2.0 * c);
    // The dot draws a smaller core in a halo: its sprite is a little larger to hold the glow.
    // Work under way: bands of light sweep across the formed mark (or logo), each point stirring and
    // turning blue as one passes, so a long boot step never looks stuck.
    float sweep = pow(0.5 + 0.5 * sin(uTime * 2.4 - (T.x * 0.8 + T.y * 0.45) * 0.045), 10.0) * c * uStir;
    p = mix(drift, T.xy + shim * (0.9 + 2.2 * sweep), c); a = mix(a, mix(0.92, 0.78, uLight), c) * (1.0 - 0.25 * sweep) + 0.08 * sweep; s = mix(s, mix(2.3, 2.0, uLight) * mix(1.0, 1.35, isDot), c) * (1.0 + 0.3 * sweep); tint = max(acc * 0.85 * c, 0.75 * sweep); dt = isDot * c;
  } else if (kind == ${TEXT}.0) {
    // Type: still on its grid, as strong as the mark.
    p = T.xy; a = uTextAlpha; s = 1.5; tint = acc; firm = 1.0;
  } else if (kind == ${UI}.0) {
    p = T.xy + shim * 0.45; a = mix(0.8, 0.85, uLight); s = mix(1.75, 2.1, uLight); tint = acc * 0.9;
  } else if (kind == ${CODEBAR}.0) {
    // A row of round dots along each token, close enough to read as one rounded bar; written in
    // with the caret, a few px into place, left to right.
    float typed = smoothstep(T.z, T.z + 0.01, head);
    p = T.xy + vec2(-3.0 * (1.0 - typed), 0.0); a = mix(uBar.y, uBar.z, acc) * typed; s = uBar.x; tint = acc * mix(0.7, 1.0, uLight) * typed; firm = 1.0;
    // A diff's lines: a soft wash of green or red, the removed ones a little fainter.
    added = add * 0.7 * typed; danger = del * 0.62; a *= 1.0 - 0.3 * del;
  } else if (kind == ${DIFFMARK}.0) {
    // The gutter's thin stroke beside a diff's line, in its colour, drawn with the line.
    float typed = smoothstep(T.z, T.z + 0.01, head);
    p = T.xy; a = mix(0.7, 0.85, uLight) * typed; s = mix(1.7, 2.0, uLight); tint = 0.0; firm = 1.0;
    added = add * typed; danger = del * 0.85;
  } else if (kind == ${CARET}.0) {
    p = caret + T.xy; a = 0.95 * uBlink; s = mix(1.9, 2.1, uLight); tint = 1.0; firm = 1.0;
  } else if (kind == ${SCATTER}.0) {
    p = aStart.xy * uHalf; a = (0.07 + 0.15 * depth) * step(0.5, fract(aSeed.x * 3.17)); danger = 1.0; tint = 0.0;
  } else if (kind == ${METER}.0) {
    // A progress bar in points (T.z: how far along it each sits): the track faint, the done part
    // lit in the accent, a glint riding its head.
    float lit = step(T.z, uMeter);
    float hd = (T.z - uMeter) * 36.0;
    float head = exp(-hd * hd) * step(0.002, uMeter) * step(uMeter, 0.998);
    p = T.xy + shim * 0.35 * (lit + head); a = mix(mix(0.15, 0.22, uLight), mix(0.95, 0.85, uLight), lit) + 0.45 * head; s = mix(1.4, 1.85, lit) + 1.3 * head; tint = max(lit, head); firm = 1.0;
  } else if (kind == ${FALLEN}.0) {
    // T.z: how far it fell (0 still standing, 1 on the heap): what fell is fainter and smaller.
    p = T.xy; a = mix(mix(0.62, 0.7, uLight), 0.32, T.z); s = mix(mix(2.1, 2.0, uLight), 1.6, T.z); tint = 0.0; danger = acc; firm = 1.0;
  }
}

void main() {
  float depth = 0.45 + 0.55 * aStart.z;
  float t = uTime * aSeed.y;
  vec2 drift = aStart.xy * uHalf + wander(t, aSeed.x) * 18.0 * depth * (1.0 - 0.85 * uCalm);
  vec2 pa, pb; float aa, ab, sa, sb, ta, tb, da, db, na, nb, fa, fb, ga, gb;
  place(aA, uHeadA, uCaretA, drift, depth, pa, aa, sa, ta, da, na, fa, ga);
  place(aB, uHeadB, uCaretB, drift, depth, pb, ab, sb, tb, db, nb, fb, gb);
  // Each point leaves a little later than the last, and travels on an arc.
  float m = clamp((uMix - fract(aSeed.y * 7.13) * 0.35) / 0.65, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec2 d = pb - pa;
  vec2 side = normalize(vec2(-d.y, d.x) + 1e-5);
  vec2 pos = mix(pa, pb, m) + side * sin(m * PI) * length(d) * 0.18 * (aSeed.w - 0.5);
  float alpha = mix(aa, ab, m), size = mix(sa, sb, m), tint = mix(ta, tb, m);
  if (uSwap > 0.5) {
    // To or from code, in place: what both have (the window, the caret, the field) slides to where
    // it now is; the rest goes top to bottom, line by line, shrinking as it fades, and the new comes
    // in where it lands once the old in its spot has gone. Nothing crosses the pane, and no point
    // ever shows the two at once.
    float kA = floor(aA.w + 0.01), kB = floor(aB.w + 0.01);
    bool keep = kA == kB && (kA == ${FIELD}.0 || (uSwap > 1.5 && (kA == ${UI}.0 || kA == ${CARET}.0) && length(pb - pa) < 40.0));
    if (keep) {
      float q = smoothstep(0.0, 0.5, uMix);
      pos = mix(pa, pb, q); alpha = mix(aa, ab, q); size = mix(sa, sb, q); tint = mix(ta, tb, q);
    } else {
      float ya = clamp(pa.y / (2.0 * uHalf.y), 0.0, 1.0), yb = clamp(pb.y / (2.0 * uHalf.y), 0.0, 1.0);
      float out0 = 0.5 * ya, in0 = max(out0 + 0.18, 0.18 + 0.5 * yb);
      float gone = clamp((uMix - out0) / 0.18, 0.0, 1.0), come = clamp((uMix - in0) / 0.18, 0.0, 1.0);
      pos = gone < 1.0 ? pa - vec2(4.0 * gone, 0.0) : pb;
      alpha = gone < 1.0 ? aa * (1.0 - gone) : ab * come;
      size = gone < 1.0 ? sa * (1.0 - 0.5 * gone) : sb;
      tint = gone < 1.0 ? ta : tb;
    }
  }
  // The idle field leans toward the pointer; words and code stay put.
  vec2 toP = uPointer - pos;
  pos += toP * 0.1 * depth * uPointerOn * (1.0 - mix(fa, fb, m)) * exp(-dot(toP, toP) / (2.0 * 200.0 * 200.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 0.0, 1.0);
  gl_PointSize = size * uDpr;
  vDot = mix(ga, gb, m);
  // A slow wave of light through the dot, across it and around.
  float wave = 0.5 + 0.5 * sin(uTime * 1.9 - (pos.x * 0.21 + pos.y * 0.13) + aSeed.x * 1.5);
  vGlow = vDot * wave * wave;
  vAlpha = alpha;
  vTint = tint;
  vDanger = mix(da, db, m);
  vAdded = mix(na, nb, m);
}`;

export const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uDanger;
uniform vec3 uAdded;
uniform float uOpacity;
uniform float uLight;
varying float vAlpha;
varying float vTint;
varying float vDanger;
varying float vAdded;
varying float vDot;
varying float vGlow;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  // On light a firmer core, so neighbours join into a stroke instead of a stipple.

  // The mark's dot (vDot): a small bright core in a soft halo, lit by the wave passing through it (vGlow),
  // a touch lighter and more violet where the wave is. Every other point: the plain round one.
  float core = 1.0 - smoothstep(mix(0.15, 0.22, uLight), 0.5, d); // edges in order: reversed ones are undefined in GLSL
  float spark = (1.0 - smoothstep(0.08, 0.26, d)) * (0.7 + 0.3 * vGlow);
  float halo = (1.0 - smoothstep(0.0, 0.5, d)) * (0.14 + 0.3 * vGlow) * (1.0 - 0.4 * uLight);
  float shape = mix(core, max(spark, halo), vDot);
  vec3 accent = mix(uAccent, min(uAccent * vec3(1.06, 0.92, 1.28) + 0.1, 1.0), vGlow * vDot);
  gl_FragColor = vec4(mix(mix(mix(uColor, accent, vTint), uAdded, vAdded), uDanger, vDanger * 0.85), shape * vAlpha * uOpacity);
}`;
