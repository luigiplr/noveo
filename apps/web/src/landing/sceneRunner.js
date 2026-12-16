// Draws a page's three.js scenes, wherever they run: in a Worker on canvases the page handed over
// (sceneWorker.ts), or on the page itself where a Worker can't draw WebGL (sceneMount.ts). One
// renderer whose frame is copied into each scene's own 2D canvas, so the page holds one WebGL
// context. The scenes themselves (scenes.js, platformScenes.js) are a kit: build(v, w, h) makes a
// view's scene, update(v, b, t) moves it for time t. Everything the page knows (sizes, tone,
// pointer, whether a view is on screen, the tab hidden) arrives through set() and page();
// what the scenes tell the page (a lit tile, a label's place) leaves through emit().
// Off-screen views don't draw, a hidden tab draws nothing, and reduced motion gets one still frame.
import * as THREE from "three";

/**
 * A 2D context to rasterise text and icons into, with the document's fonts on the page, the
 * worker's in a worker. One, reused: a build samples dozens of strings and paths, and each caller
 * sets the canvas's width first, which clears it and resets its state.
 */
let scratch = null;
function ctx2d() {
  if (scratch) return scratch;
  const c = typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  return (scratch = c.getContext("2d", { willReadFrequently: true }));
}

/**
 * The runner, or null without WebGL. `canvas`: an OffscreenCanvas to draw on in a worker
 * (three makes its own on the page). `emit(key, value)` hears only changes for plain values.
 */
export function createRunner({ canvas, dpr, reduced, emit, kit: makeKit }) {
  let renderer;
  // No depth or stencil buffer: every material draws with depthTest off, so they'd only cost memory and clears.
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, depth: false, stencil: false, powerPreference: "low-power" }); }
  catch { return null; } // no WebGL: the page reads the same without its pictures
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);
  renderer.setPixelRatio(dpr);

  const sent = new Map();
  const kit = makeKit({
    dpr, reduced, ctx2d,
    emit(key, value) {
      if (typeof value !== "object" && sent.get(key) === value) return;
      sent.set(key, value); emit(key, value);
    },
  });
  /** @type {Map<number, any>} */
  const views = new Map();
  let hidden = false, raf = 0, bufW = 0, bufH = 0;

  // A scene's other GPU resources (its `extra`: a panel's geometry and material) go with it.
  const drop = (v) => { if (v.built) { v.built.geo.dispose(); v.built.mat.dispose(); v.built.extra?.forEach((x) => x.dispose()); v.built = null; } };
  function fit(v) {
    const { w, h } = v;
    if (!w || !h || (v.built && !v.dirty && v.built.w === w && v.built.h === h && v.built.tone === v.tone)) return;
    const keep = v.built ? v.t0 : performance.now();
    drop(v);
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    // Setting a size reallocates the canvas even when it's the same: only on a real change.
    if (v.canvas.width !== cw || v.canvas.height !== ch) {
      v.canvas.width = cw; v.canvas.height = ch;
      // "copy" replaces what's there, so a frame needs no clear first (a resize resets it).
      v.ctx.globalCompositeOperation = "copy";
    }
    v.built = kit.build(v, w, h);
    v.built.tone = v.tone; v.dirty = false; v.t0 = keep;
  }
  function render(v, now) {
    const b = v.built; if (!b) return;
    const t = reduced ? 40 : (now - v.t0) / 1000;
    b.u.uTime.value = t;
    kit.update(v, b, t);
    // A scene may draw smaller than its canvas (spec.scale) and be scaled up as it's copied.
    const k = b.spec.scale ?? 1, rw = Math.max(1, Math.round(b.w * k)), rh = Math.max(1, Math.round(b.h * k));
    if (b.spec.ridge) b.u.uRes.value.set(rw * dpr, rh * dpr);
    if (rw > bufW || rh > bufH) { bufW = Math.max(bufW, rw); bufH = Math.max(bufH, rh); renderer.setSize(bufW, bufH, false); }
    renderer.setViewport(0, 0, rw, rh); renderer.setScissor(0, 0, rw, rh);
    renderer.clear();
    renderer.render(b.scene, b.camera);
    const src = renderer.domElement;
    v.ctx.drawImage(src, 0, src.height - rh * dpr, rw * dpr, rh * dpr, 0, 0, v.canvas.width, v.canvas.height);
  }
  function loop() {
    raf = 0;
    // performance.now(), not rAF's own timestamp: a worker's may count from somewhere else.
    const now = performance.now();
    let any = false;
    // One scene failing (a build that throws, a shader a GPU won't take) stops only that scene.
    for (const v of views.values()) if (v.visible && !v.broken) {
      any = true;
      // At most 60 frames a second (a 120 Hz display would double the work for nothing), or the
      // scene's own spec.fps. A view that fell behind (off screen, a slow frame) starts again now.
      if (!reduced) {
        if (now < v.due - 1) continue;
        const step = 1000 / (v.built?.spec.fps ?? 60);
        v.due = now - v.due > step ? now + step : v.due + step;
      }
      kit.before?.(v, now);
      try { fit(v); render(v, now); }
      catch (e) { v.broken = true; console.warn(`[scenes] the ${v.name} picture stopped`, e); }
    }
    if (!reduced && !hidden && any) raf = requestAnimationFrame(loop);
  }
  const kick = () => { if (!raf && !hidden) raf = requestAnimationFrame(loop); };

  // A context the browser takes back (the GPU reset, too many pages open) comes back empty:
  // rebuild every scene on it then.
  const gl = renderer.domElement;
  const onLost = (e) => { e.preventDefault(); if (raf) cancelAnimationFrame(raf); raf = 0; };
  const onRestored = () => { bufW = bufH = 0; views.forEach((v) => { v.built = null; v.broken = false; }); kick(); };
  gl.addEventListener("webglcontextlost", onLost);
  gl.addEventListener("webglcontextrestored", onRestored);

  return {
    add(id, name, canvas, init) {
      const ctx = canvas.getContext("2d");
      ctx.globalCompositeOperation = "copy";
      views.set(id, { id, name, canvas, ctx, built: null, visible: false, t0: performance.now(), due: 0, pointer: [0, 0], lean: [0, 0], w: 0, h: 0, tone: "dark", ...init });
      kick();
    },
    set(id, patch) {
      const v = views.get(id); if (!v) return;
      const { rebuild, ...rest } = patch;
      Object.assign(v, rest);
      if (rebuild) v.dirty = true;
      // The pointer alone waits for the next frame; it doesn't start one (reduced motion holds still).
      if (rebuild || Object.keys(rest).some((k) => k !== "pointer")) kick();
    },
    page(isHidden) { hidden = isHidden; if (hidden && raf) { cancelAnimationFrame(raf); raf = 0; } kick(); },
    /**
     * Builds every scene again (the fonts its text is drawn in have loaded). Marked, not dropped:
     * each keeps its clock, so a scene already playing doesn't start over, and one off screen
     * waits until it's seen.
     */
    rebuild() { views.forEach((v) => { if (v.built) v.dirty = true; }); kick(); },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      gl.removeEventListener("webglcontextlost", onLost);
      gl.removeEventListener("webglcontextrestored", onRestored);
      views.forEach(drop); views.clear();
      renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
