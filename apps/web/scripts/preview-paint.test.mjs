// The preview's paint shim (src/previewPaint.ts): WebGL keeps its drawing buffer for screenshots, and
// a hidden preview's pending frames can be drawn by hand before one.   node --test scripts/preview-paint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { PAINT_SHIM, drawFrames } from "../src/previewPaint.ts";

/** A window whose requestAnimationFrame never fires, like a hidden tab's, with the shim run in it. */
function hiddenWindow() {
  const asked = [];
  class Canvas { getContext(type, opts) { asked.push([type, opts]); return {}; } }
  let n = 0;
  const w = {
    requestAnimationFrame: () => ++n,
    cancelAnimationFrame: () => {},
    document: { querySelector: (s) => (s === "canvas" ? {} : null) },
  };
  runInNewContext(PAINT_SHIM.replace(/^<script>|<\/script>$/g, ""), { window: w, HTMLCanvasElement: Canvas, performance, setTimeout });
  return { w, canvas: new Canvas(), asked };
}

test("WebGL contexts keep their drawing buffer; 2D ones are left alone", () => {
  const { canvas, asked } = hiddenWindow();
  canvas.getContext("webgl2", { antialias: true });
  canvas.getContext("2d");
  // The options come from the shim's own realm: compare as plain JSON.
  assert.equal(JSON.stringify(asked), JSON.stringify([["webgl2", { antialias: true, preserveDrawingBuffer: true }], ["2d", null]]));
});

test("a hidden preview's animation loop is drawn by hand, up to three frames", async () => {
  const { w } = hiddenWindow();
  let frames = 0;
  const loop = () => { frames++; w.requestAnimationFrame(loop); };
  w.requestAnimationFrame(loop);
  assert.equal(await drawFrames(w), true);
  assert.equal(frames, 3);
});
