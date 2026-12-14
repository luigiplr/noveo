// The session record the Chat writes for fx-term (src/ui/fxSession.ts): fx only resumes one
// whose keys come in its own order, so the order is pinned here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SESSION_KEYS, sessionRecord } from "../src/ui/fxSession.ts";

test("a new record has fx's keys in fx's order", () => {
  const r = sessionRecord({}, "s1", [{ role: "user" }], "m", 5);
  assert.deepEqual(Object.keys(r), [...SESSION_KEYS]);
  assert.equal(r.created_at_ms, 5);
  assert.deepEqual(r.preferences, { model: "m", effort: "auto", fast_mode: false, provider: "gateway" });
});

test("what fx stored before is kept, in fx's order, with keys it added at the end", () => {
  const base = {
    permission_state: { rules: ["x"] }, extra: 1, created_at_ms: 1, total_input_tokens: 9,
    preferences: { effort: "high", model: "old" }, context_history_start: 3, id: "old",
  };
  const r = sessionRecord(base, "s1", [1, 2, 3, 4], "new", 5);
  assert.deepEqual(Object.keys(r), [...SESSION_KEYS, "extra"]);
  assert.equal(r.id, "s1");
  assert.equal(r.created_at_ms, 1);
  assert.equal(r.total_input_tokens, 9);
  assert.deepEqual(r.permission_state, { rules: ["x"] });
  assert.equal(r.preferences.effort, "high");
  assert.equal(r.preferences.model, "new");
  assert.equal(r.context_history_start, 3);
  assert.equal(sessionRecord(base, "s1", [1], "new", 5).context_history_start, 0);
});
