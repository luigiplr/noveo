// When a Vercel sign-in's deploy token is renewed (src/deploy/vercelTokens.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { needsRenewal, RENEW_BEFORE_MS, withTokens } from "../src/deploy/vercelTokens.ts";

const now = 1_000_000_000_000;

test("a pasted token is never renewed", () => {
  assert.equal(needsRenewal({ token: "t" }, now), false);
  assert.equal(needsRenewal({ token: "t", expiresAt: now - 1 }, now), false);
});

test("a sign-in renews only close to expiry", () => {
  const c = { token: "a", refreshToken: "r" };
  assert.equal(needsRenewal({ ...c, expiresAt: now + RENEW_BEFORE_MS + 1 }, now), false);
  assert.equal(needsRenewal({ ...c, expiresAt: now + RENEW_BEFORE_MS }, now), true);
  assert.equal(needsRenewal({ ...c, expiresAt: now - 1 }, now), true);
  assert.equal(needsRenewal(c, now), false);
});

test("new tokens keep the team and an unrotated refresh token", () => {
  const c = { token: "a", refreshToken: "r", expiresAt: 1, user: "u", teamId: "team_1", teamName: "T", choices: [{ id: "team_1", name: "T" }] };
  assert.deepEqual(withTokens(c, { accessToken: "b", expiresAt: 2 }), { ...c, token: "b", expiresAt: 2 });
  assert.equal(withTokens(c, { accessToken: "b", refreshToken: "r2" }).refreshToken, "r2");
});
