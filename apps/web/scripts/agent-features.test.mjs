// Focused harness behavior: bounded output and repeated-call circuit breaking.
//   node --test scripts/agent-features.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTextPage, outputPreview, textPage } from "../src/tools/output.ts";
import { TurnProgress } from "../src/tools/progress.ts";

test("large output keeps a head, tail, omission count and full-output path", () => {
  const text = "start\n" + "x".repeat(30_000) + "\nend";
  const out = outputPreview(text, "/tmp/noveo/output/1.log");
  assert.ok(out.startsWith("start\n"));
  assert.ok(out.endsWith("\nend"));
  assert.ok(out.includes("Full output: /tmp/noveo/output/1.log"));
  assert.ok(out.includes("characters omitted"));
  assert.ok(out.length < text.length);
});

test("file pages report exact next offsets and stay bounded", () => {
  const text = "a".repeat(2500);
  assert.deepEqual(textPage(text, 0, 500), { text: "a".repeat(500), offset: 0, limit: 500, total: 2500, next: 500 });
  const second = textPage(text, 500, 5000);
  assert.equal(second.text.length, 2000);
  assert.equal(second.limit, 5000);
  assert.equal(second.next, undefined);
  const formatted = formatTextPage("a.txt", text, 500, 500);
  assert.ok(formatted.includes("characters 501–1000 of 2500"));
  assert.ok(formatted.includes("Next offset: 1000"));
  assert.equal(formatTextPage("short.txt", "short"), "short");
});

const call = (progress, id, name, input, isError = false) => {
  progress.start({ id, name, input });
  return progress.end({ id, name, isError });
};

test("an identical failed call steers once, then stops", () => {
  const p = new TurnProgress();
  assert.equal(call(p, "1", "read_file", { path: "a" }, true), null);
  assert.equal(call(p, "2", "read_file", { path: "a" }, true), "steer");
  assert.equal(call(p, "3", "read_file", { path: "a" }, true), "stop");
  assert.equal(call(p, "4", "read_file", { path: "a" }, true), null, "cancel is requested once");
});

test("argument order does not disguise a repeated call", () => {
  const p = new TurnProgress();
  assert.equal(call(p, "1", "run", { command: "false", background: false }, true), null);
  assert.equal(call(p, "2", "run", { background: false, command: "false" }, true), "steer");
});

test("different calls and real edits do not trip the guard", () => {
  const p = new TurnProgress();
  for (let i = 0; i < 20; i++) assert.equal(call(p, `r${i}`, "read_file", { path: `f${i}` }), null);
  assert.equal(call(p, "a", "check_preview", { path: "/" }), null);
  assert.equal(call(p, "b", "check_preview", { path: "/" }), "steer");
  assert.equal(call(p, "w", "write_file", { path: "a", content: "new" }), null);
  assert.equal(call(p, "c", "check_preview", { path: "/" }), null, "an edit starts a fresh verification cycle");
  assert.equal(call(p, "d", "check_preview", { path: "/" }), "steer");
});

test("browser actions make a fresh screenshot meaningful", () => {
  const p = new TurnProgress();
  for (let i = 0; i < 4; i++) {
    assert.equal(call(p, `s${i}`, "get_window_state", { query: "Save" }), null);
    assert.equal(call(p, `c${i}`, "click", { element_index: i }), null);
  }
});

test("ordinary repeated success gets a warning before cancellation", () => {
  const p = new TurnProgress();
  assert.equal(call(p, "1", "web_search", { query: "same" }), null);
  assert.equal(call(p, "2", "web_search", { query: "same" }), null);
  assert.equal(call(p, "3", "web_search", { query: "same" }), "steer");
  assert.equal(call(p, "4", "web_search", { query: "same" }), "stop");
});
