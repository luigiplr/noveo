// The preview's paint shim (src/previewPaint.ts): WebGL keeps its drawing buffer for screenshots, and
// a hidden preview's pending frames can be drawn by hand before one.   node --test scripts/preview-paint.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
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
  new Function("window", "HTMLCanvasElement", PAINT_SHIM.replace(/^<script>|<\/script>$/g, ""))(w, Canvas);
  return { w, canvas: new Canvas(), asked };
}

test("WebGL contexts keep their drawing buffer; 2D ones are left alone", () => {
  const { canvas, asked } = hiddenWindow();
  canvas.getContext("webgl2", { antialias: true });
  canvas.getContext("2d");
  assert.deepEqual(asked, [["webgl2", { antialias: true, preserveDrawingBuffer: true }], ["2d", undefined]]);
});

test("a hidden preview's animation loop is drawn by hand, up to three frames", async () => {
  const { w } = hiddenWindow();
  let frames = 0;
  const loop = () => { frames++; w.requestAnimationFrame(loop); };
  w.requestAnimationFrame(loop);
  assert.equal(await drawFrames(w), true);
  assert.equal(frames, 3);
});
