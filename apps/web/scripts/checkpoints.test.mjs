// The History panel's checkpoint list (src/ui/checkpointList.ts): titles, pruning, times.
//   node --test scripts/checkpoints.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { addCheckpoint, ago, titleOf } from "../src/ui/checkpointList.ts";

const cp = (sha, at, thumb) => ({ sha, title: sha, at, files: 1, added: 1, removed: 0, ...(thumb ? { thumb } : {}) });

test("titles are one short line", () => {
  assert.equal(titleOf("  make the **header**\nblue  "), "make the header blue");
  assert.equal(titleOf(""), "Changes");
  assert.equal(titleOf("one two three four", 12), "one two…");
});

test("newest first, one per commit, capped", () => {
  let list = [];
  for (let i = 0; i < 5; i++) list = addCheckpoint(list, cp(`s${i}`, i * 1000), 3);
  assert.deepEqual(list.map((c) => c.sha), ["s4", "s3", "s2"]);
  list = addCheckpoint(list, { ...cp("s4", 4000), title: "again" }, 3);
  assert.equal(list.length, 3);
  assert.equal(list[0].title, "again");
});

test("past the byte budget the oldest lose their thumbnail, not their place", () => {
  let list = [];
  for (let i = 0; i < 4; i++) list = addCheckpoint(list, cp(`s${i}`, i, "x".repeat(10)), 10, 25);
  assert.deepEqual(list.map((c) => Boolean(c.thumb)), [true, true, false, false]);
  assert.equal(list.length, 4);
});

test("relative times", () => {
  const now = 10_000_000_000;
  assert.equal(ago(now - 5_000, now), "just now");
  assert.equal(ago(now - 5 * 60_000, now), "5 min. ago");
  assert.equal(ago(now - 26 * 3600_000, now), "yesterday");
});
