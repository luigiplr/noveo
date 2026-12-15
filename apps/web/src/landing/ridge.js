// The hero's picture (scenes.js bRidge): ridges at dusk in one fragment shader on a full-screen
// quad. Five noise ridges step from pale to near black, mist drifts between them, the far ones
// lean a little with the pointer, and a fine grain keeps the gradients from banding. It draws at
// a fraction of the canvas's size (spec.scale) and is scaled up, since nothing in it is sharp, and
// at 30 fps (spec.fps): it's the heaviest shader on the page and its mist moves slowly.
// The ridge lines come from a table (ridgeHeights.ts) that the SVG under the canvas (Ridges.tsx)
// draws too, so the two are the same picture and the page can show one before the other.
import * as THREE from "three";
import { RIDGES, RIDGE_FROM, RIDGE_STEP, RIDGE_SCALE } from "./ridgeHeights.ts";

const N = RIDGES[0].length;

const FRAG = `
  precision highp float;
  uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform sampler2D uLines;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
  vec3 rgb(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
  // Ridge i's height at ax, straight between the table's samples like the SVG's path.
  float line(float i, float ax) {
    float u = clamp((ax - ${RIDGE_FROM.toFixed(4)}) / ${RIDGE_STEP.toFixed(4)}, 0.0, ${(N - 1).toFixed(1)});
    float k = min(floor(u), ${(N - 2).toFixed(1)}), y = (i + 0.5) / 5.0;
    return mix(texture2D(uLines, vec2((k + 0.5) / ${N.toFixed(1)}, y)).r, texture2D(uLines, vec2((k + 1.5) / ${N.toFixed(1)}, y)).r, u - k);
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes;
    float ax = (uv.x - 0.5) * uRes.x / uRes.y;
    vec3 col = mix(rgb(70.0, 88.0, 110.0), rgb(47.0, 64.0, 86.0), smoothstep(0.5, 1.0, uv.y));
    col = mix(rgb(135.0, 138.0, 150.0), col, smoothstep(0.30, 0.52, uv.y));
    col = mix(rgb(214.0, 172.0, 142.0), col, smoothstep(0.22, 0.36, uv.y));
    col += vec3(1.0, 0.82, 0.62) * exp(-length(vec2(ax * 0.55, (uv.y - 0.30) * 1.6)) * 3.2) * 0.32;
    for (int i = 0; i < 5; i++) {
      float d = float(i) / 4.0;
      float k = mix(1.3, 0.8, d), lean = uMouse.x * mix(0.01, 0.06, d);
      float x = ax * k + float(i) * 7.31 + lean;
      float h = line(float(i), ax + lean / k) + uMouse.y * mix(0.0, 0.012, d);
      vec3 rc = mix(rgb(124.0, 142.0, 163.0), rgb(10.0, 11.0, 12.0), pow(d, 0.8));
      float depth = clamp((h - uv.y) / 0.16, 0.0, 1.0);
      float m = fbm(vec2(x * 2.2 - uTime * 0.012 * (1.0 + d), uv.y * 9.0 + float(i) * 5.0));
      rc = mix(rc, mix(rgb(190.0, 178.0, 172.0), rgb(60.0, 74.0, 90.0), d), depth * (0.35 + 0.5 * m) * (1.0 - d * 0.9));
      // Edges in order: reversed ones are undefined in GLSL.
      col = mix(col, rc, 1.0 - smoothstep(h - 0.003, h + 0.003, uv.y));
    }
    col = mix(rgb(10.0, 11.0, 12.0), col, smoothstep(0.0, 0.10, uv.y));
    col += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.022;
    gl_FragColor = vec4(col, 1.0);
  }`;

/** Builds the ridge scene for a canvas `w`×`h` CSS px; scenes.js renders it like the others. */
export function makeRidge(w, h) {
  const geo = new THREE.PlaneGeometry(2, 2);
  const lines = new THREE.DataTexture(Float32Array.from(RIDGES.flat(), (v) => v / RIDGE_SCALE), N, RIDGES.length, THREE.RedFormat, THREE.FloatType);
  lines.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: FRAG, depthTest: false, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uMouse: { value: new THREE.Vector2() }, uLines: { value: lines } },
  });
  mat.addEventListener("dispose", () => lines.dispose());
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), u: mat.uniforms, geo, mat, spec: { ridge: true, scale: 0.5, fps: 30 }, w, h };
}
