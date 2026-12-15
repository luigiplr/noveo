// Pull requests after a save to GitHub: the title and body, which sign-ins may open one, and
// reusing an open one.   node --test scripts/github-pull.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareUrl, openOrReuse, prBlocker, prRefusal, prText } from "../src/githubPull.ts";

test("the title is the last turn's summary, the body lists recent changes oldest first", () => {
  const t = prText({ project: "Timer", message: "Update from Noveo", subjects: ["Add a dark mode toggle.", "Fix the reset button.", "Fix the reset button.", "Start"] });
  assert.equal(t.title, "Add a dark mode toggle.");
  assert.match(t.body, /^Recent changes:\n\n- Fix the reset button\.\n- Add a dark mode toggle\.\n\nMade with \[Noveo\]/);
});

test("a typed message wins the title; no history falls back to the project", () => {
  assert.equal(prText({ project: "Timer", message: "  Ship the landing page ", subjects: ["Add a hero."] }).title, "Ship the landing page");
  const empty = prText({ project: "Timer", subjects: ["Start"] });
  assert.equal(empty.title, "Update Timer");
  assert.equal(empty.body, "Made with [Noveo](https://noveo.dev).");
  assert.ok(prText({ project: "x", subjects: ["a ".repeat(60)] }).title.length <= 72);
});

test("long histories show the newest and count the rest", () => {
  const subjects = Array.from({ length: 14 }, (_, i) => `Change ${14 - i}`);
  const { body } = prText({ project: "x", subjects, max: 3 });
  assert.match(body, /- …and 11 earlier\n- Change 12\n- Change 13\n- Change 14\n/);
});

test("each sign-in: app permissions, classic scopes, fine-grained tokens", () => {
  assert.equal(prBlocker({ kind: "app", permissions: { contents: "write", pull_requests: "write" } }), null);
  assert.match(prBlocker({ kind: "app", permissions: { contents: "write" } }), /app can't/);
  assert.match(prBlocker({ kind: "app" }), /app can't/);
  assert.equal(prBlocker({ kind: "token", scopes: "repo, workflow" }), null); // Noveo's own OAuth client
  assert.equal(prBlocker({ kind: "token", scopes: "gist, read:org, repo" }), null); // gh's
  assert.equal(prBlocker({ kind: "token", scopes: "public_repo" }), null);
  assert.match(prBlocker({ kind: "token", scopes: "gist" }), /token can't/);
  // Fine-grained: GitHub says when it's tried.
  assert.equal(prBlocker({ kind: "token" }), null);
  assert.equal(prBlocker({ kind: "token", scopes: "", fineGrained: true }), null);
});

test("refusals fall back to the compare page; other failures don't", () => {
  for (const s of [401, 403, 404]) assert.ok(prRefusal(s));
  assert.ok(prRefusal(422, "Validation Failed: No commits between main and noveo/x"));
  assert.equal(prRefusal(422, "Validation Failed: something else"), null);
  assert.equal(prRefusal(500), null);
  assert.equal(compareUrl("me", "app", "main", "noveo/timer"), "https://github.com/me/app/compare/main...noveo%2Ftimer?expand=1");
});

function fakeApi(open) {
  const calls = [];
  return {
    calls,
    list: async (head, base) => { calls.push(["list", head, base]); return open; },
    create: async (p) => { calls.push(["create", p]); return { number: 7, html_url: "https://github.com/me/app/pull/7" }; },
  };
}

test("an open pull request for the branch is reused", async () => {
  const api = fakeApi([{ number: 3, html_url: "https://github.com/me/app/pull/3" }]);
  const r = await openOrReuse(api, { owner: "me", branch: "noveo/timer", base: "main", title: "t", body: "b" });
  assert.deepEqual(r, { number: 3, html_url: "https://github.com/me/app/pull/3", reused: true });
  assert.deepEqual(api.calls, [["list", "me:noveo/timer", "main"]]);
});

test("without one, a new pull request is made", async () => {
  const api = fakeApi([]);
  const r = await openOrReuse(api, { owner: "me", branch: "noveo/timer", base: "main", title: "t", body: "b" });
  assert.equal(r.reused, false);
  assert.equal(r.number, 7);
  assert.deepEqual(api.calls[1], ["create", { head: "noveo/timer", base: "main", title: "t", body: "b" }]);
});
