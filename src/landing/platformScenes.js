// The platform pages' pictures (PlatformPage.tsx), in the landing's own style and the same
// way: one three.js renderer whose frame is copied into each scene's 2D canvas, so the page
// holds one WebGL context. Off-screen scenes don't draw, a hidden tab draws nothing, and reduced
// motion gets one still frame. Loaded after the page has painted.
//   bRidge  the hero's ridges at dusk (ridge.js, as on the homepage)
//   bStars  faint stars over the hero's sky (stars.js)
//   pLogo   the stack's logo in points, gathered from the sky; every few seconds it unfolds into
//           what you build with it (a page of content, or an app's screen) and folds back, some
//           points in the stack's own colour, leaning with the pointer
//   pRun    how it runs, in 3D: your app over the framework over its runtime over Linux, plates
//           of points that part as they come into view, a stream rising through them
import * as THREE from "three";
import { makeRidge } from "./ridge.js";
import { makeStars } from "./stars.js";

const INK = new THREE.Color("#f4f1ea");
const ACCENT = new THREE.Color("#8fb0ff");

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` points inside a 24-unit SVG path, centred, in units of its size, y down. */
function sampleMark(path, n, rand) {
  const G = 180;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = G;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.scale(G / 24, G / 24);
  ctx.fill(new Path2D(path));
  const data = ctx.getImageData(0, 0, G, G).data;
  const inside = [];
  for (let i = 0; i < G * G; i++) if (data[i * 4 + 3] > 128) inside.push(i);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const at = inside.length ? inside[Math.floor(rand() * inside.length)] : 0;
    out[i * 2] = ((at % G) + rand()) / G - 0.5;
    out[i * 2 + 1] = (Math.floor(at / G) + rand()) / G - 0.5;
  }
  return out;
}

/** What you build, as points in an area about 1.5 wide and 1 tall (y down), with no frame: a page of content
 *  (a header, a big picture, an article beside a column) or an app's screen (a sidebar, a bar,
 *  numbers and a chart). */
function sampleShape(kind, n, rand) {
  const parts = [];
  const rect = (x0, y0, x1, y1, w, fill = false) => parts.push({ x0, y0, x1, y1, w, fill });
  // No frame round it: an outline of points reads as a box. A bar on top, and the content.
  rect(-0.7, -0.5, 0.7, -0.46, 1, true); // its bar
  if (kind === "site") {
    rect(-0.62, -0.34, 0.62, -0.06, 3, true); // the picture
    for (let i = 0; i < 5; i++) rect(-0.62, 0.02 + i * 0.07, -0.62 + (i === 4 ? 0.5 : 0.82), 0.035 + i * 0.07, 1, true); // the article
    rect(0.3, 0.02, 0.62, 0.36, 2); // a column beside it
  } else {
    rect(-0.75, -0.42, -0.45, 0.5, 2, true); // a sidebar
    for (let i = 0; i < 3; i++) rect(-0.38 + i * 0.37, -0.32, -0.08 + i * 0.37, -0.12, 2); // three numbers
    rect(-0.38, -0.04, 0.66, 0.4, 2); // a chart's frame
  }
  const weight = parts.reduce((s, p) => s + p.w, 0);
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    let u = rand() * weight, p = parts[0];
    for (const q of parts) { if ((u -= q.w) <= 0) { p = q; break; } }
    let x, y;
    if (p.fill) { x = p.x0 + rand() * (p.x1 - p.x0); y = p.y0 + rand() * (p.y1 - p.y0); }
    else {
      const w = p.x1 - p.x0, h = p.y1 - p.y0, d = rand() * 2 * (w + h);
      if (d < w) { x = p.x0 + d; y = p.y0; } else if (d < w + h) { x = p.x1; y = p.y0 + d - w; }
      else if (d < 2 * w + h) { x = p.x1 - (d - w - h); y = p.y1; } else { x = p.x0; y = p.y1 - (d - 2 * w - h); }
    }
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  }
  // The chart's line, on an app's screen: a few points along a rising curve, over the rest.
  if (kind !== "site") for (let i = 0; i < n * 0.06; i++) { const t = rand(); out[i * 2] = -0.34 + t * 0.96; out[i * 2 + 1] = 0.34 - t * 0.28 - Math.sin(t * 9) * 0.04; }
  return out;
}

/** A brand colour that reads against the dusk sky: black (Next.js) is the ink, and a dark one
 *  (WordPress's navy) is lifted toward white until it's light enough to show. */
function brandColor(hex) {
  const c = new THREE.Color(`#${hex}`);
  const lum = (x) => 0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b;
  if (lum(c) < 0.06) return INK.clone();
  for (let i = 0; i < 8 && lum(c) < 0.5; i++) c.lerp(INK, 0.25);
  return c;
}

const FRAG = `
  uniform vec3 uInk, uAccent, uBrand;
  varying float vAlpha, vTint, vBrand, vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    // Edges in order: reversed ones are undefined in GLSL.
    float core = 1.0 - smoothstep(0.15, 0.5, d);
    float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.35 * vGlow;
    vec3 c = mix(mix(uInk, uAccent, vTint), uBrand, vBrand);
    gl_FragColor = vec4(mix(c, vec3(1.0), vGlow * 0.25), max(core, halo) * vAlpha);
  }`;

// --- pLogo: the logo, and what you build with it -------------------------------------------
const LOGO_VERT = `
  uniform float uTime, uMorph, uGather, uDpr;
  uniform vec2 uSize, uLean;
  attribute vec2 aLogo, aShape;
  attribute vec4 aInfo; // x: seed, y: depth (parallax and size), z: 1 for a brand point
  varying float vAlpha, vTint, vBrand, vGlow;
  void main() {
    float seed = aInfo.x, depth = aInfo.y;
    float k = min(uSize.x * 0.62, uSize.y * 0.72);
    vec2 c = uSize * 0.5;
    // Gathered from the sky, each point a little after the last.
    float g = clamp((uGather - fract(seed * 7.3) * 0.9) / 1.3, 0.0, 1.0); g = g * g * (3.0 - 2.0 * g);
    // Logo to shape and back, staggered, on an arc.
    float m = clamp(uMorph * 1.5 - fract(seed * 3.1) * 0.5, 0.0, 1.0); m = m * m * (3.0 - 2.0 * m);
    vec2 shape = aShape * vec2(1.05, 1.0);
    vec2 d = shape - aLogo;
    vec2 p = mix(aLogo, shape, m) + vec2(-d.y, d.x) * (fract(seed * 5.7) - 0.5) * sin(m * 3.14159) * 0.7;
    // Where it starts: a soft ring round the logo's place, unseen until it moves, then spiralling
    // in to its point (a haze condensing, not a box of dots).
    float a0 = fract(seed * 91.7) * 6.28318;
    // Kept inside the canvas (it is about 0.8 of k from the centre to its nearest edge), so the
    // haze is never cut off by the canvas's own edges.
    vec2 from = vec2(cos(a0), sin(a0)) * (0.5 + sqrt(fract(seed * 57.3)) * 0.22);
    vec2 q = mix(from, p, g);
    float turn = (1.0 - g) * 2.2;
    p = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
    p += vec2(sin(uTime * 0.7 + seed * 40.0), cos(uTime * 0.6 + seed * 31.0)) * 0.004;
    // A band of light across it every few seconds.
    float band = exp(-pow((p.x + p.y * 0.6 - (fract(uTime * 0.14) * 3.2 - 1.6)) / 0.1, 2.0)) * g;
    vec2 px = c + p * k + uLean * (depth - 0.5) * 26.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(px, 0.0, 1.0);
    gl_PointSize = (2.0 + depth * 1.4 + band * 1.4) * uDpr;
    vAlpha = smoothstep(0.0, 0.45, g) * (0.8 + depth * 0.2) + band * 0.3;
    vBrand = aInfo.z * (1.0 - m);
    vTint = m * step(0.72, fract(seed * 13.1));
    // A soft glow on every point once gathered, so the shape holds against a bright sky.
    vGlow = max(band, g * 0.45);
  }`;

function makeLogo(w, h, dpr, opts) {
  const rand = mulberry(0x9e37);
  const N = Math.round(Math.min(7000, Math.max(3000, (w * h) / 50)));
  const logo = sampleMark(opts.mark, N, rand), shape = sampleShape(opts.shape, N, rand);
  const info = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) info.set([rand(), rand(), rand() < 0.34 ? 1 : 0, 0], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute("aLogo", new THREE.BufferAttribute(logo, 2));
  geo.setAttribute("aShape", new THREE.BufferAttribute(shape, 2));
  geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: LOGO_VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uMorph: { value: 0 }, uGather: { value: 0 }, uDpr: { value: dpr },
      uSize: { value: new THREE.Vector2(w, h) }, uLean: { value: new THREE.Vector2() },
      uInk: { value: INK }, uAccent: { value: ACCENT }, uBrand: { value: brandColor(opts.hex) },
    },
  });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(points);
  return { scene, camera: new THREE.OrthographicCamera(0, w, 0, h, -10, 10), u: mat.uniforms, geo, mat, spec: { logo: true }, w, h };
}

/** The logo's cycle (s): gathered by 2, unfolds at 6, holds, folds back at 11, every 14. */
const CYCLE = 14;
function morphAt(t) {
  if (t < 6) return 0;
  const c = (t - 6) % CYCLE;
  return c < 1.4 ? c / 1.4 : c < 5 ? 1 : c < 6.4 ? 1 - (c - 5) / 1.4 : 0;
}

// --- pRun: how it runs ------------------------------------------------------------------------
const RUN_VERT = `
  uniform float uTime, uOpen, uDpr;
  attribute vec4 aInfo; // x: seed, y: layer (0 top .. 3 bottom), z: 0 plate, 1 its picture, 2 the stream; w: brand
  varying float vAlpha, vTint, vBrand, vGlow;
  void main() {
    vec3 p = position;
    float seed = aInfo.x, kind = aInfo.z;
    float spread = mix(0.16, 1.0, uOpen);
    vGlow = 0.0; vTint = 0.0; vBrand = aInfo.w;
    if (kind > 1.5) {
      // The stream: from Linux up through each layer to your app.
      float t = fract(uTime * (0.18 + fract(seed * 7.1) * 0.08) + seed);
      p.y = mix(-1.65, 1.65, t) * spread;
      vAlpha = sin(t * 3.14159) * 0.85; vTint = 1.0; vGlow = 0.6;
    } else {
      p.y = position.y * spread + sin(uTime * 0.8 + aInfo.y * 1.7) * 0.025;
      vAlpha = kind > 0.5 ? 0.85 : 0.4;
      float band = exp(-pow((p.x - (fract(uTime * 0.12 + aInfo.y * 0.21) * 4.4 - 2.2)) / 0.18, 2.0));
      vAlpha += band * 0.3; vGlow = band * 0.5;
      if (aInfo.y < 0.5) vTint = 1.0;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (kind > 0.5 ? 1.7 : 1.3) * uDpr * (9.0 / -mv.z);
  }`;

// The framework's points (vBrand 1) take its colour, its runtime's (vBrand 2) the runtime's.
const RUN_FRAG = FRAG
  .replace("uniform vec3 uInk, uAccent, uBrand;", "uniform vec3 uInk, uAccent, uBrand, uBrand2;")
  .replace("vec3 c = mix(mix(uInk, uAccent, vTint), uBrand, vBrand);", "vec3 c = mix(mix(uInk, uAccent, vTint), vBrand > 1.5 ? uBrand2 : uBrand, min(vBrand, 1.0));");

const PW = 3.2, PD = 2.2, LAYER_Y = [1.65, 0.55, -0.55, -1.65];

function makeRun(w, h, dpr, opts) {
  const rand = mulberry(0x51ed);
  const pos = [], info = [];
  const add = (x, y, z, layer, kind, brand) => { pos.push(x, y, z); info.push(rand(), layer, kind, brand); };
  const plate = (layer, n) => {
    for (let i = 0; i < n; i++) {
      const d = rand() * 2 * (PW + PD);
      let x, z;
      if (d < PW) { x = -PW / 2 + d; z = -PD / 2; } else if (d < PW + PD) { x = PW / 2; z = -PD / 2 + d - PW; }
      else if (d < 2 * PW + PD) { x = PW / 2 - (d - PW - PD); z = PD / 2; } else { x = -PW / 2; z = PD / 2 - (d - 2 * PW - PD); }
      add(x, LAYER_Y[layer], z, layer, 0, 0);
    }
  };
  // Top: your app, drawn as its screen.
  plate(0, 340);
  const shape = sampleShape(opts.shape, 700, rand);
  for (let i = 0; i < 700; i++) add(shape[i * 2] * PW * 0.6, LAYER_Y[0], shape[i * 2 + 1] * PD * 0.82, 0, 1, 0);
  // The framework and its runtime, each with its logo laid on the plate, in its own colour.
  for (const [layer, mark, brand] of [[1, opts.mark, 1], [2, opts.runtimeMark, 2]]) {
    plate(layer, 340);
    const m = sampleMark(mark, 900, rand);
    for (let i = 0; i < 900; i++) add(m[i * 2] * 1.5, LAYER_Y[layer], m[i * 2 + 1] * 1.5, layer, 1, brand);
  }
  // Bottom: Linux in WebAssembly, a grid of cells.
  plate(3, 340);
  for (let i = 0; i < 900; i++) add((Math.floor(rand() * 16) + 0.5) / 16 * PW * 0.86 - PW * 0.43, LAYER_Y[3], (Math.floor(rand() * 10) + 0.5) / 10 * PD * 0.8 - PD * 0.4, 3, 1, 0);
  // The stream rising through them.
  for (let i = 0; i < 260; i++) { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.22; add(Math.cos(a) * r, 0, Math.sin(a) * r, 0, 2, 0); }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: RUN_VERT, fragmentShader: RUN_FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uOpen: { value: 0 }, uDpr: { value: dpr },
      uInk: { value: INK }, uAccent: { value: ACCENT }, uBrand: { value: brandColor(opts.hex) }, uBrand2: { value: brandColor(opts.runtimeHex) },
    },
  });
  const points = new THREE.Points(geo, mat); points.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(points);
  return { scene, camera: new THREE.PerspectiveCamera(32, w / h, 0.1, 100), u: mat.uniforms, geo, mat, spec: { run: true }, w, h };
}

/**
 * Mounts every scene under `root`. `opts`: the stack's mark (a 24-unit path) and colour (hex,
 * no #), its runtime's, and the shape its logo unfolds into ("site" or "app").
 */
export function mountPlatformScenes(root, opts) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" }); }
  catch { return { dispose() {} }; } // no WebGL: the page reads the same without its pictures
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);
  root.dataset.points = "on";
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);

  const views = [...root.querySelectorAll("canvas[data-scene]")].map((canvas) => ({
    canvas, name: canvas.dataset.scene, ctx: canvas.getContext("2d"), built: null, visible: false, t0: performance.now(), pointer: [0, 0], lean: [0, 0], seen: 0,
  }));
  function fit(v) {
    const r = v.canvas.getBoundingClientRect();
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h || (v.built && v.built.w === w && v.built.h === h)) return;
    if (v.built) { v.built.geo.dispose(); v.built.mat.dispose(); }
    v.canvas.width = Math.round(w * dpr); v.canvas.height = Math.round(h * dpr);
    v.built = v.name === "bRidge" ? makeRidge(w, h) : v.name === "bStars" ? makeStars(w, h, dpr) : v.name === "pRun" ? makeRun(w, h, dpr, opts) : makeLogo(w, h, dpr, opts);
  }

  let bufW = 0, bufH = 0;
  function render(v, now) {
    const b = v.built; if (!b) return;
    const t = reduced ? 40 : (now - v.t0) / 1000;
    const u = b.u;
    u.uTime.value = t;
    const w = b.w, h = b.h;
    v.lean[0] += (v.pointer[0] - v.lean[0]) * 0.05; v.lean[1] += (v.pointer[1] - v.lean[1]) * 0.05;
    if (b.spec.ridge) u.uMouse.value.set(v.lean[0] * 0.5, -v.lean[1] * 0.5);
    else if (b.spec.stars) u.uLean.value.set(-v.lean[0], -v.lean[1]);
    else if (b.spec.logo) {
      u.uGather.value = reduced ? 9 : t;
      u.uMorph.value = reduced ? 0 : morphAt(t);
      u.uLean.value.set(v.lean[0], v.lean[1]);
      u.uSize.value.set(w, h);
    } else if (b.spec.run) {
      // It opens the first time it's seen, then breathes, turning slowly and leaning with the pointer.
      u.uOpen.value = 1; // the stack is open from the first frame, not unfolding out of nothing
      const yaw = -0.6 + (reduced ? 0 : Math.sin(t * 0.18) * 0.3) + v.lean[0] * 0.3;
      const pitch = 0.42 + v.lean[1] * 0.12, dist = w < 560 ? 12.5 : 10.5;
      b.camera.aspect = w / h;
      b.camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
      b.camera.lookAt(0, 0, 0);
      b.camera.updateProjectionMatrix();
    }
    const k = b.spec.scale ?? 1, rw = Math.max(1, Math.round(w * k)), rh = Math.max(1, Math.round(h * k));
    if (b.spec.ridge) u.uRes.value.set(rw * dpr, rh * dpr);
    if (rw > bufW || rh > bufH) { bufW = Math.max(bufW, rw); bufH = Math.max(bufH, rh); renderer.setSize(bufW, bufH, false); }
    renderer.setViewport(0, 0, rw, rh); renderer.setScissor(0, 0, rw, rh);
    renderer.clear();
    renderer.render(b.scene, b.camera);
    const src = renderer.domElement;
    v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
    v.ctx.drawImage(src, 0, src.height - rh * dpr, rw * dpr, rh * dpr, 0, 0, v.canvas.width, v.canvas.height);
  }

  let raf = 0;
  function loop(now) {
    raf = 0;
    for (const v of views) if (v.visible && !v.broken) {
      // The 3D stack opens from the moment it first comes into view, not from page load.
      if (v.name === "pRun" && !v.seen) { v.seen = 1; v.t0 = now; }
      try { fit(v); render(v, now); }
      catch (e) { v.broken = true; console.warn(`[platform] the ${v.name} picture stopped`, e); }
    }
    if (!reduced && document.visibilityState === "visible" && views.some((v) => v.visible)) raf = requestAnimationFrame(loop);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) { const v = views.find((x) => x.canvas === e.target); if (v) v.visible = e.isIntersecting; }
    kick();
  }, { rootMargin: "120px" });
  const offs = [];
  views.forEach((v) => {
    io.observe(v.canvas);
    const host = v.canvas.closest("[data-lean]") ?? v.canvas.parentElement;
    const move = (e) => { const r = host.getBoundingClientRect(); v.pointer = [((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2]; };
    const leave = () => { v.pointer = [0, 0]; };
    host.addEventListener("pointermove", move); host.addEventListener("pointerleave", leave);
    offs.push(() => { host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); });
  });
  const ro = new ResizeObserver(() => { views.forEach((v) => { if (v.visible) fit(v); }); kick(); });
  ro.observe(root);
  document.addEventListener("visibilitychange", kick);
  const gl = renderer.domElement;
  const onLost = (e) => { e.preventDefault(); if (raf) cancelAnimationFrame(raf); raf = 0; };
  const onRestored = () => { bufW = bufH = 0; views.forEach((v) => { v.built = null; v.broken = false; }); kick(); };
  gl.addEventListener("webglcontextlost", onLost);
  gl.addEventListener("webglcontextrestored", onRestored);
  kick();

  return {
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      io.disconnect(); ro.disconnect();
      offs.forEach((f) => f());
      document.removeEventListener("visibilitychange", kick);
      gl.removeEventListener("webglcontextlost", onLost);
      gl.removeEventListener("webglcontextrestored", onRestored);
      views.forEach((v) => { if (v.built) { v.built.geo.dispose(); v.built.mat.dispose(); } });
      renderer.dispose(); renderer.forceContextLoss();
      delete root.dataset.points;
    },
  };
}
