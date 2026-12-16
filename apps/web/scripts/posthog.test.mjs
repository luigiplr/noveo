import assert from "node:assert/strict";
import { test } from "node:test";
import { isPostHogPath, NOVEO_POSTHOG_KEY } from "../src/posthog.ts";

test("Noveo has its own public PostHog ingestion key", () => {
  assert.match(NOVEO_POSTHOG_KEY, /^phc_[A-Za-z0-9]{44}$/u);
});

test("PostHog covers only public marketing pages", () => {
  for (const path of ["/", "/agents", "/plugins", "/privacy", "/terms", "/build/nextjs", "/build/wordpress/"]) assert.equal(isPostHogPath(path), true, path);
  for (const path of ["/app", "/app/project", "/join", "/join/invite", "/oauth/callback", "/billing/success", "/api/sites", "/llms.txt", "/build/nextjs/extra"]) {
    assert.equal(isPostHogPath(path), false, path);
  }
});
