// The preview's device frame (src/ui/previewDevice.ts): a Tablet or Phone keeps its CSS width
// and scales down, bezel and all, to fit a narrower pane.   node --test scripts/preview-device.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEZEL, DEVICE_GAP, deviceFit, deviceStyle, scaleLabel } from "../src/ui/previewDevice.ts";

const phone = { device: "phone", rotated: false };
const tablet = { device: "tablet", rotated: false };

test("Desktop has no frame", () => {
  assert.equal(deviceFit({ device: "desktop", rotated: false }, 1200, 800), null);
});

test("a pane big enough shows the device at its own size, never taller", () => {
  assert.deepEqual(deviceFit(phone, 1000, 2000), { width: 390, height: 844, scale: 1, bezel: BEZEL.phone });
});

test("a shorter pane scales the phone down and keeps its shape", () => {
  const fit = deviceFit(phone, 1000, 600 + 2 * DEVICE_GAP);
  assert.equal(fit.width, 390);
  assert.equal(fit.height, 844);
  assert.equal(fit.scale, 600 / (844 + 2 * BEZEL.phone));
});

test("a narrower pane scales the frame down and keeps the device's width", () => {
  const fit = deviceFit(tablet, 640 + 2 * DEVICE_GAP, 2000);
  assert.equal(fit.width, 820);
  // The bezel scales with it, so the whole frame fits the pane's width.
  assert.equal(fit.scale, 640 / (820 + 2 * BEZEL.tablet));
  assert.equal(fit.height, 1180);
  assert.equal(scaleLabel(fit.scale), "75%");
});

test("sideways, the frame keeps both sides and fits the tighter one", () => {
  const fit = deviceFit({ device: "phone", rotated: true }, 1000, 300 + 2 * DEVICE_GAP);
  assert.equal(fit.width, 844);
  assert.equal(fit.height, 390);
  assert.equal(fit.scale, 300 / (390 + 2 * BEZEL.phone));
  assert.deepEqual(deviceFit({ device: "phone", rotated: true }, 2000, 2000), { width: 844, height: 390, scale: 1, bezel: BEZEL.phone });
});

test("the style centres the frame and scales it only when needed", () => {
  assert.equal(deviceStyle({ width: 390, height: 700, scale: 1 }).transform, "translate(-50%, -50%)");
  const s = deviceStyle({ width: 820, height: 1000, scale: 0.75 });
  assert.deepEqual(s, { width: "820px", height: "1000px", left: "50%", top: "50%", transform: "translate(-50%, -50%) scale(0.75)" });
  assert.equal(scaleLabel(1), null);
  assert.equal(scaleLabel(null), null);
  assert.equal(scaleLabel(0.75), "75%");
});
