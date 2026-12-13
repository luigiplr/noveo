// What the Publish button does on a click, and the "Published 2 min ago" wording (src/deploy/publishPlan.ts).
//   node --test scripts/publish-plan.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, changedSince, publishPlan } from "../src/deploy/publishPlan.ts";

const rec = { provider: "vercel", url: "https://my-app.vercel.app", at: 1000, hash: "abc" };
const prefs = (over = {}) => ({ target: "vercel", names: { vercel: "my-app" }, last: { vercel: rec }, ids: {}, ...over });
const yes = () => true;

test("never published: pick a host", () => {
  assert.deepEqual(publishPlan(null, yes), { kind: "pick" });
  assert.deepEqual(publishPlan(prefs({ target: null }), yes), { kind: "pick" });
  assert.deepEqual(publishPlan(prefs({ last: {} }), yes), { kind: "pick" });
});

test("a download is not a host", () => {
  assert.deepEqual(publishPlan(prefs({ target: "zip", last: { zip: { ...rec, provider: "zip" } } }), yes), { kind: "pick" });
});

test("published: update the same place, under the same name", () => {
  assert.deepEqual(publishPlan(prefs(), yes), { kind: "update", provider: "vercel", name: "my-app", last: rec });
  assert.equal(publishPlan(prefs({ names: {} }), yes).name, "my-app");
});

test("a forgotten token or an unreachable host goes back to the picker", () => {
  assert.equal(publishPlan(prefs(), () => false).kind, "pick");
  assert.equal(publishPlan(prefs(), yes, () => false).kind, "pick");
});

test("changes since the last publish", () => {
  assert.equal(changedSince(undefined, "x", true), false);
  assert.equal(changedSince(rec, "abc", true), false);
  assert.equal(changedSince(rec, "def", false), true);
  assert.equal(changedSince(rec, undefined, true), true);
  assert.equal(changedSince(rec, undefined, false), false);
  assert.equal(changedSince({ ...rec, hash: undefined }, "abc", true), true);
});

test("ago", () => {
  assert.equal(ago(0, 30_000), "just now");
  assert.equal(ago(0, 2 * 60_000 + 5), "2 min ago");
  assert.equal(ago(0, 3 * 3600_000), "3 h ago");
  assert.equal(ago(0, 4 * 86400_000), "4 d ago");
});
