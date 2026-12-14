// The hero's stars (scenes.js bStars): a sparse field of points over the ridge shader, so the
// particle look of the scenes below starts at the top. Thinning toward the horizon, each
// twinkling a little; the field shifts a few pixels with the pointer. Drawn into a
// transparent canvas, so without WebGL the sky is simply clear. Brightness falls off steeply,
// as in a real sky: most stars are faint, a handful are bright, with a soft glow and a colour
// from blue-white to warm. Now and then a star catches the light: a quick flare with four thin
// spikes, each on its own slow rhythm, so only a few glint at once.
import * as THREE from "three";

const VERT = `
  uniform float uTime, uDpr; uniform vec2 uLean;
  attribute vec4 aInfo; // size, brightness, seed, colour (0 blue-white, 1 warm)
  varying float vA; varying float vWarm; varying float vGlow; varying float vGlint; varying float vScale;
  void main() {
    vec3 p = position;
    p.xy += uLean * (4.0 + aInfo.x * 6.0);
    // Twinkle: two quick sines a little out of step, so it flickers rather than pulses. Bright
    // stars hold steadier; faint ones dip further.
    float depth = mix(0.5, 0.22, smoothstep(0.3, 0.9, aInfo.y));
    float f = 0.5 + 0.5 * (0.6 * sin(uTime * (1.6 + aInfo.z * 2.2) + aInfo.z * 60.0) + 0.4 * sin(uTime * (3.1 + aInfo.z * 1.7) + aInfo.z * 23.0));
    float tw = 1.0 - depth * f;
    vA = aInfo.y * tw;
    vWarm = aInfo.w;
    vGlow = smoothstep(0.55, 1.0, aInfo.y);
    // A glint: a sharp peak of a slow sine, for stars bright enough to show one.
    float glint = pow(max(0.0, sin(uTime * (0.3 + aInfo.z * 0.45) + aInfo.z * 91.0)), 48.0) * smoothstep(0.2, 0.45, aInfo.y);
    vGlint = glint; vScale = 1.0 + 3.0 * glint;
    vA = max(vA, glint * 0.9);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uDpr * aInfo.x * vScale + uDpr * 6.0 * glint;
  }`;
const FRAG = `
  varying float vA; varying float vWarm; varying float vGlow; varying float vGlint; varying float vScale;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q) * vScale;
    // Four thin spikes, only while it glints.
    float spikes = (exp(-abs(q.y) * 70.0) * exp(-abs(q.x) * 6.0) + exp(-abs(q.x) * 70.0) * exp(-abs(q.y) * 6.0)) * vGlint;
    if (d > 0.5 && spikes < 0.01) discard;
    vec3 c = mix(vec3(0.86, 0.91, 1.0), vec3(1.0, 0.85, 0.68), vWarm);
    // A sharp core; the bright ones add a soft halo round it.
    float core = 1.0 - smoothstep(0.0, mix(0.5, 0.14, vGlow), d);
    float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.35 * vGlow;
    float body = d > 0.5 ? 0.0 : core + halo;
    gl_FragColor = vec4(mix(c, vec3(1.0), max(core * vGlow * 0.5, vGlint * 0.6)), body * vA + spikes);
  }`;

/** Builds the star field for a canvas `w`×`h` CSS px. */
export function makeStars(w, h, dpr) {
  let s = 17;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const n = Math.round((w * h) / 7000), pos = [], info = [];
  for (let i = 0; i < n; i++) {
    // More near the top, thinning out toward the ridges.
    const y = Math.pow(rnd(), 1.6) * h * 0.58;
    const fade = 1 - Math.max(0, (y / h - 0.36) / 0.22);
    // A steep power law, like apparent magnitude: m near 0 for most, near 1 for a few.
    const m = Math.pow(rnd(), 7);
    const tone = rnd(), warm = tone > 0.8 ? 0.6 + rnd() * 0.4 : tone < 0.35 ? 0 : rnd() * 0.3;
    pos.push(rnd() * w, y, 0);
    info.push(1 + m * 6.5, (0.14 + m * 0.86) * (0.75 + 0.25 * fade) * Math.max(fade, m > 0.5 ? 0.6 : 0), rnd(), warm);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uDpr: { value: dpr }, uLean: { value: new THREE.Vector2() } },
  });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(points);
  return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { stars: true, fps: 30 }, w, h }; // slow twinkles: 30 fps reads the same
}
