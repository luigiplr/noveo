// worker/sites/turnstile.ts: when a new noveo.site, or agreeing to the terms, needs the Turnstile check, with a fake siteverify.
import { test } from "node:test";
import assert from "node:assert/strict";
import { humanProblem, turnstileOn, TERMS_ACTION, TURNSTILE_ACTION } from "../worker/sites/turnstile.ts";

const on = { TURNSTILE_SECRET: "secret", TURNSTILE_SITE_KEY: "site-key" };
const fake = (verdict) => {
  const calls = [];
  const verify = async (...args) => { calls.push(args); if (verdict instanceof Error) throw verdict; return verdict; };
  return { verify, calls };
};

test("without the secret or site key there's no check", async () => {
  const { verify, calls } = fake({ success: false });
  assert.equal(await humanProblem({}, { pro: false, token: null, ip: null }, verify), null);
  assert.equal(await humanProblem({ TURNSTILE_SECRET: "secret" }, { pro: false, token: null, ip: null }, verify), null);
  assert.equal(calls.length, 0);
  assert.equal(turnstileOn({}, false), false);
});

test("Pro never asks", async () => {
  const { verify, calls } = fake({ success: false });
  assert.equal(await humanProblem(on, { pro: true, token: null, ip: null }, verify), null);
  assert.equal(calls.length, 0);
  assert.equal(turnstileOn(on, true), false);
  assert.equal(turnstileOn(on, false), true);
});

test("a free account needs a token that passes", async () => {
  const missing = fake({ success: true });
  assert.match(await humanProblem(on, { pro: false, token: null, ip: null }, missing.verify), /person/);
  assert.equal(missing.calls.length, 0);

  const good = fake({ success: true, action: TURNSTILE_ACTION });
  assert.equal(await humanProblem(on, { pro: false, token: "tok", ip: "203.0.113.5" }, good.verify), null);
  assert.deepEqual(good.calls, [["tok", "secret", "203.0.113.5"]]);

  const bad = fake({ success: false, "error-codes": ["timeout-or-duplicate"] });
  assert.match(await humanProblem(on, { pro: false, token: "tok", ip: null }, bad.verify), /expired/);
});

test("a token made for another action doesn't pass", async () => {
  const { verify } = fake({ success: true, action: "login" });
  assert.ok(await humanProblem(on, { pro: false, token: "tok", ip: null }, verify));
});

test("siteverify failing refuses the new site and says to try again", async () => {
  const { verify } = fake(new Error("down"));
  const original = console.error;
  console.error = () => {};
  try {
    assert.match(await humanProblem(on, { pro: false, token: "tok", ip: null }, verify), /Try again/);
  } finally {
    console.error = original;
  }
});

test("the terms check takes only a token made for the terms", async () => {
  const terms = { pro: false, token: "tok", ip: null, action: TERMS_ACTION };
  const publish = fake({ success: true, action: TURNSTILE_ACTION });
  assert.match(await humanProblem(on, terms, publish.verify), /expired/);
  const good = fake({ success: true, action: TERMS_ACTION });
  assert.equal(await humanProblem(on, terms, good.verify), null);
  assert.match(await humanProblem(on, { ...terms, token: null }, good.verify), /person first/);
});
