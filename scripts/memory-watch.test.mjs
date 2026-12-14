// When Linux's memory counts as short (src/memoryWatch.ts), so the app offers a project more.
//   node --test scripts/memory-watch.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTight } from "../src/memoryWatch.ts";

const at = (availableKiB, oomKills = 0) => ({ totalKiB: 2_000_000, availableKiB, oomKills });

test("one low reading is a moment, two in a row are short", () => {
  assert.equal(isTight(at(100_000), null), false);
  assert.equal(isTight(at(100_000), at(900_000)), false);
  assert.equal(isTight(at(100_000), at(150_000)), true);
});

test("plenty free is never short", () => {
  assert.equal(isTight(at(900_000), at(900_000)), false);
});

test("a process the OOM killer stopped is short at once", () => {
  assert.equal(isTight(at(900_000, 1), at(900_000, 0)), true);
  assert.equal(isTight(at(900_000, 1), at(900_000, 1)), false);
});
