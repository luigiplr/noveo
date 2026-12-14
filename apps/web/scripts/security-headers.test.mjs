// The CSP's form targets (worker/headers.ts): the GitHub App manifest is a form POST from the
// sign-in popup, which is about:blank and inherits the page's policy (src/githubApp.ts). Without
// github.com in form-action, the popup stays blank.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SECURITY_HEADERS } from "../worker/headers.ts";

const directive = (name) => SECURITY_HEADERS["Content-Security-Policy"].split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";

test("forms may post to this origin and to GitHub's app manifest page only", () => {
  assert.deepEqual(directive("form-action").split(/\s+/).slice(1), ["'self'", "https://github.com"]);
});

test("the page stays cross-origin isolated", () => {
  assert.equal(SECURITY_HEADERS["Cross-Origin-Opener-Policy"], "same-origin");
  assert.equal(SECURITY_HEADERS["Cross-Origin-Embedder-Policy"], "require-corp");
});
