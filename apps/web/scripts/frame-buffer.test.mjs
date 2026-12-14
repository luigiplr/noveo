// Streamed deltas gathered and applied once (src/ui/factory/frameBuffer.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { frameBuffer } from "../src/ui/factory/frameBuffer.ts";

test("deltas are applied together, once", async () => {
  const applied = [];
  const b = frameBuffer((t) => applied.push(t));
  b.add("a");
  b.add("b");
  b.add("c");
  assert.deepEqual(applied, []);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(applied, ["abc"]);
});

test("flush applies at once, and an empty flush applies nothing", () => {
  const applied = [];
  const b = frameBuffer((t) => applied.push(t));
  b.flush();
  b.add("x");
  b.flush();
  b.flush();
  assert.deepEqual(applied, ["x"]);
});
