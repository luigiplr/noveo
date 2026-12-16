// gh.noveo.dev's repo paths and redirects, and the one-shot /app deep link they produce.
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { parseRepo, parseRepoPath } = await import("../src/githubRepo.ts");
const { githubAppUrl } = await import("../worker/githubOpen.ts");
const { captureDeepLink, pendingLink, clearPendingLink } = await import("../src/plugins/deepLink.ts");

test("repo names accept GitHub URLs, SSH and bare names", () => {
  for (const input of ["luigiplr/noveo", "https://github.com/luigiplr/noveo", "github.com/luigiplr/noveo.git", "git@github.com:luigiplr/noveo.git"]) {
    assert.deepEqual(parseRepo(input), { owner: "luigiplr", name: "noveo" }, input);
  }
  assert.equal(parseRepo("https://gitlab.com/luigiplr/noveo"), null);
  assert.equal(parseRepo("noveo"), null);
});

test("gh paths name a repo and optionally a branch, not another GitHub page", () => {
  assert.deepEqual(parseRepoPath("/luigiplr/noveo"), { owner: "luigiplr", name: "noveo" });
  assert.deepEqual(parseRepoPath("/luigiplr/noveo.git/"), { owner: "luigiplr", name: "noveo" });
  assert.deepEqual(parseRepoPath("/luigiplr/noveo/tree/feature/docs"), { owner: "luigiplr", name: "noveo", branch: "feature/docs" });
  assert.deepEqual(parseRepoPath("/luigiplr/noveo/tree/release%2Fv2"), { owner: "luigiplr", name: "noveo", branch: "release/v2" });
  for (const path of ["/", "/luigiplr", "/luigiplr/noveo/issues", "/luigiplr/noveo/blob/main/README.md", "/luigiplr/noveo/tree/", "/bad%2Fowner/noveo", "/luigiplr/..", "/luigiplr/%ZZ"]) {
    assert.equal(parseRepoPath(path), null, path);
  }
});

test("production redirects to the canonical app without covering the import with the tour", () => {
  const target = githubAppUrl(new URL("https://gh.noveo.dev/luigiplr/noveo"), "noveo.dev");
  assert.equal(target?.href, "https://noveo.dev/app?github=luigiplr%2Fnoveo&intro=0");
  const branch = githubAppUrl(new URL("https://gh.noveo.dev/luigiplr/noveo/tree/feature/docs"), "noveo.dev");
  assert.equal(branch?.href, "https://noveo.dev/app?github=luigiplr%2Fnoveo&branch=feature%2Fdocs&intro=0");
  assert.equal(githubAppUrl(new URL("https://gh.noveo.dev.evil.example/luigiplr/noveo"), "noveo.dev"), null);
  assert.equal(githubAppUrl(new URL("https://noveo.dev/luigiplr/noveo"), "noveo.dev"), null);
  assert.equal(githubAppUrl(new URL("https://gh.noveo.dev/"), "noveo.dev"), null);
});

test("local gh hosts keep their scheme and port", () => {
  assert.equal(
    githubAppUrl(new URL("http://gh.noveo.localhost:5173/luigiplr/noveo"), "noveo.dev")?.href,
    "http://noveo.localhost:5173/app?github=luigiplr%2Fnoveo&intro=0",
  );
});

test("the app captures a repo link once and keeps unrelated query parameters", () => {
  clearPendingLink();
  const oldHistory = globalThis.history;
  const replacements = [];
  globalThis.history = { state: null, replaceState: (...args) => replacements.push(args) };
  try {
    const href = "https://noveo.dev/app?github=luigiplr%2Fnoveo&branch=main&intro=0&x=1";
    captureDeepLink({ search: "?github=luigiplr%2Fnoveo&branch=main&intro=0&x=1", href });
    assert.deepEqual(pendingLink(), { kind: "github", repo: { owner: "luigiplr", name: "noveo", branch: "main" } });
    assert.equal(replacements.length, 1);
    assert.equal(String(replacements[0][2]), "https://noveo.dev/app?intro=0&x=1");
  } finally {
    clearPendingLink();
    if (oldHistory === undefined) delete globalThis.history;
    else globalThis.history = oldHistory;
  }
});

test("noveo.dev/agents' link opens Settings on Agents, and nothing else does", () => {
  clearPendingLink();
  const oldHistory = globalThis.history;
  const replacements = [];
  globalThis.history = { state: null, replaceState: (...args) => replacements.push(args) };
  try {
    captureDeepLink({ search: "?settings=network", href: "https://noveo.dev/app?settings=network" });
    assert.equal(pendingLink(), null);
    captureDeepLink({ search: "?settings=agents", href: "https://noveo.dev/app?settings=agents" });
    assert.deepEqual(pendingLink(), { kind: "settings", page: "agents" });
    assert.equal(String(replacements.at(-1)[2]), "https://noveo.dev/app");
  } finally {
    clearPendingLink();
    if (oldHistory === undefined) delete globalThis.history;
    else globalThis.history = oldHistory;
  }
});
