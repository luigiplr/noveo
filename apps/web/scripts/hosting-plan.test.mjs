// worker/sites/plan.ts: who gets hosting on noveo.site, and with what limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planFor } from "../worker/sites/plan.ts";

test("a free account gets the free tier while it's on", () => {
  const plan = planFor({ FREE_HOSTING: "1" }, false);
  assert.ok(plan);
  assert.equal(plan.pro, false);
  assert.equal(plan.sites, 3);
  assert.equal(plan.siteBytes, 100 * 1024 * 1024);
  assert.equal(plan.badge, true);
  assert.ok(Number.isFinite(plan.publishesPerDay));
  assert.ok(Number.isFinite(plan.uploadsPerDay));
});

test("with the free tier off, only Pro hosts", () => {
  assert.equal(planFor({}, false), null);
  assert.equal(planFor({ FREE_HOSTING: "0" }, false), null);
  assert.equal(planFor({}, true)?.pro, true);
});

test("Pro has more room, no badge and no daily cap", () => {
  const plan = planFor({ FREE_HOSTING: "1", SITES_PER_USER: "12" }, true);
  assert.ok(plan);
  assert.equal(plan.sites, 12);
  assert.equal(plan.badge, false);
  assert.equal(plan.publishesPerDay, Infinity);
  assert.equal(plan.uploadsPerDay, Infinity);
  assert.ok(plan.siteBytes > planFor({ FREE_HOSTING: "1" }, false).siteBytes);
});
