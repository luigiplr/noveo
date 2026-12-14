// The one history list (src/ui/historyRows.ts): titles, order, refs, and changes between file sets.
//   node --test scripts/history-rows.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { historyRows, mapChanges, versionTitle } from "../src/ui/historyRows.ts";

const cp = (sha, title, at) => ({ sha, title, at, files: 1, added: 2, removed: 1 });

test("one title per version, without git's words", () => {
  const cps = new Map([["abc1234ff", cp("abc1234ff", "make it blue", 5)]]);
  assert.equal(versionTitle({ n: 1, label: "Start", sha: "s0" }, cps), "Starter app");
  assert.equal(versionTitle({ n: 2, label: "Made it blue.", sha: "abc1234ff" }, cps), "make it blue");
  assert.equal(versionTitle({ n: 3, label: "Restore abc1234: Made it blue." }, cps), "Restored make it blue");
  assert.equal(versionTitle({ n: 3, label: "Restore 0000000: Start" }, cps), "Restored Starter app");
  assert.equal(versionTitle({ n: 4, label: "Before restoring abc1234" }, cps), "Before a restore");
  assert.equal(versionTitle({ n: 4, label: "Before switching to Dark" }, cps), "Edits before switching");
  assert.equal(versionTitle({ n: 5, label: "Edited by hand" }, cps), "Edited by hand");
});

test("rows are newest first; older saved versions restore by number, commits by sha", () => {
  const rows = historyRows(
    [{ n: 1, label: "starter app" }, { n: 2, label: "Start", sha: "s0", time: 1000 }, { n: 3, label: "Changed it.", sha: "s1", time: 2000 }],
    [cp("s1", "change it", 2500)],
  );
  assert.deepEqual(rows.map((r) => [r.ref, r.title, r.at, r.latest]), [
    ["s1", "change it", 2500, true],
    ["s0", "Starter app", 1000, false],
    [1, "Starter app", 0, false],
  ]);
});

test("changes between two sets of files", () => {
  const a = new Map([["a.js", "one\ntwo\n"], ["gone.js", "x\n"]]);
  const b = new Map([["a.js", "one\nthree\nfour\n"], ["new.js", "y\nz\n"]]);
  assert.deepEqual(mapChanges(a, b), [
    { path: "a.js", status: "changed", added: 2, removed: 1, binary: false },
    { path: "gone.js", status: "removed", added: 0, removed: 1, binary: false },
    { path: "new.js", status: "added", added: 2, removed: 0, binary: false },
  ]);
  assert.deepEqual(mapChanges(a, a), []);
});
