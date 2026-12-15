// worker/sites/plan.ts: who gets hosting on noveo.site, and with what limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { expiresAt, INACTIVE_MONTHS, planFor, siteFate, WARN_DAYS } from "../worker/sites/plan.ts";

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

const DAY = 86_400_000;
const T = Date.UTC(2027, 0, 1);

test("a free site in use stays", () => {
  assert.equal(siteFate({ updatedAt: T - 30 * DAY, warnedAt: null }, T), "keep");
  // Just short of the warning: six months less two weeks, and a day.
  assert.equal(siteFate({ updatedAt: Date.UTC(2026, 6, 16), warnedAt: null }, T), "keep");
});

test("two weeks before six months, the owner is warned once", () => {
  assert.equal(INACTIVE_MONTHS, 6);
  assert.equal(siteFate({ updatedAt: Date.UTC(2026, 6, 14), warnedAt: null }, T), "warn");
  // Warned: it waits out the two weeks.
  assert.equal(siteFate({ updatedAt: Date.UTC(2026, 6, 14), warnedAt: T - DAY }, T), "keep");
  // A warning from before the last publish doesn't count.
  assert.equal(siteFate({ updatedAt: T - 200 * DAY, warnedAt: T - 300 * DAY }, T), "warn");
});

test("it comes down after six months, never sooner than two weeks after the warning", () => {
  assert.equal(siteFate({ updatedAt: T - 200 * DAY, warnedAt: T - WARN_DAYS * DAY }, T), "expire");
  // A sweep that warned late gives the full two weeks anyway.
  assert.equal(siteFate({ updatedAt: T - 300 * DAY, warnedAt: T - 3 * DAY }, T), "keep");
  assert.equal(expiresAt(T - 300 * DAY, T - 3 * DAY), T + 11 * DAY);
  assert.equal(expiresAt(Date.UTC(2026, 6, 14), Date.UTC(2026, 11, 31)), Date.UTC(2027, 0, 14));
});
