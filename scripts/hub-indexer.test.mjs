// The package hub's indexer (worker/hub/indexer.ts) against faked npm, GitHub and jsDelivr.
//   node --test scripts/hub-indexer.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { runIndexer } = await import("../worker/hub/indexer.ts");
const { gitBlobSha } = await import("../src/ext/catalog.ts");

const enc = (s) => new TextEncoder().encode(s);
const HEAD = "a".repeat(40);
const manifest = (name, over = {}) => ({ name, version: "1.0.0", description: `${name} does things`, keywords: ["noveo-package"], engines: { noveo: "^1.0.0" }, ...over });

async function world() {
  const goodPkg = enc(JSON.stringify(manifest("fly-kit", { author: "Ana <ana@x>" })));
  const badPkg = enc(JSON.stringify(manifest("Bad Name")));
  const notOurs = enc(JSON.stringify({ name: "web", version: "1.0.0" }));
  const routes = {
    // npm
    "https://registry.npmjs.org/-/v1/search?text=keywords%3Anoveo-package&size=250&from=0": { total: 2, objects: [
      { package: { name: "noveo-fly", version: "1.2.0", date: "2026-12-10T00:00:00Z", keywords: ["noveo-package"] } },
      { package: { name: "noveo-broken", version: "0.1.0", keywords: ["noveo-package"] } },
    ] },
    "https://registry.npmjs.org/noveo-fly/1.2.0": { ...manifest("noveo-fly", { version: "1.2.0", noveo: { displayName: "Fly" } }), dist: { integrity: "sha512-x", tarball: "https://registry.npmjs.org/noveo-fly/-/noveo-fly-1.2.0.tgz" } },
    "https://registry.npmjs.org/noveo-broken/0.1.0": { name: "noveo-broken", version: "0.1.0", engines: {}, dist: { integrity: "sha512-x", tarball: "https://registry.npmjs.org/x.tgz" } },
    "https://data.jsdelivr.com/v1/packages/npm/noveo-fly@1.2.0?structure=flat": { files: [{ name: "/package.json" }, { name: "/extensions/deploy.js" }, { name: "/skills/fly/SKILL.md" }] },
    "https://api.npmjs.org/downloads/point/last-month/noveo-fly": { downloads: 1234 },
    // GitHub
    "https://api.github.com/search/repositories?q=topic%3Anoveo-package%20fork%3Afalse%20archived%3Afalse&per_page=100&page=1": { total_count: 2, items: [
      { full_name: "ana/kits", owner: { login: "ana" }, name: "kits", default_branch: "main", fork: false, archived: false },
      { full_name: "eve/fork", owner: { login: "eve" }, name: "fork", default_branch: "main", fork: true, archived: false },
    ] },
    "https://api.github.com/repos/ana/kits/commits/main": { sha: HEAD, commit: { committer: { date: "2026-12-12T00:00:00Z" } } },
    [`https://api.github.com/repos/ana/kits/git/trees/${HEAD}?recursive=1`]: { truncated: false, tree: [
      { path: "fly/package.json", type: "blob", sha: await gitBlobSha(goodPkg) },
      { path: "fly/templates/blog/app/page.tsx", type: "blob", sha: "x" },
      { path: "bad/package.json", type: "blob", sha: await gitBlobSha(badPkg) },
      { path: "web/package.json", type: "blob", sha: await gitBlobSha(notOurs) },
      { path: "node_modules/z/package.json", type: "blob", sha: "x" },
    ] },
    [`https://cdn.jsdelivr.net/gh/ana/kits@${HEAD}/fly/package.json`]: goodPkg,
    [`https://cdn.jsdelivr.net/gh/ana/kits@${HEAD}/bad/package.json`]: badPkg,
    [`https://cdn.jsdelivr.net/gh/ana/kits@${HEAD}/web/package.json`]: notOurs,
  };
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    const r = routes[String(url)];
    if (!r) return new Response("nope", { status: 404 });
    return r instanceof Uint8Array ? new Response(r) : Response.json(r);
  };
  const data = new Map();
  const store = { getJson: async (k) => data.get(k) ?? null, putJson: async (k, v) => void data.set(k, structuredClone(v)) };
  return { fetch, store, data, calls };
}

test("merges npm and GitHub, keeps valid manifests only, and writes the pages", async () => {
  const w = await world();
  const r = await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:00:00Z") });
  assert.deepEqual([r.total, r.npm, r.git], [2, 1, 1]);
  const meta = w.data.get("index/meta.json");
  assert.deepEqual(meta, { generated: "2026-12-13T00:00:00.000Z", total: 2, pages: 1, pageSize: 200 });
  const [fly, kit] = w.data.get("index/page-1.json").entries;
  assert.equal(fly.id, "npm:noveo-fly");
  assert.equal(fly.source, "npm:noveo-fly@1.2.0");
  assert.equal(fly.downloads, 1234);
  assert.deepEqual(fly.types, ["extensions", "skills"]);
  assert.equal(fly.displayName, "Fly");
  assert.equal(kit.id, "git:github.com/ana/kits/fly");
  assert.equal(kit.source, `git:github.com/ana/kits@${HEAD}/fly`);
  assert.equal(kit.author, "Ana");
  assert.deepEqual(kit.templates.map((t) => t.slug), ["fly-kit-blog"]);
  assert.equal(kit.published, "2026-12-12T00:00:00Z");
});

test("a repo whose head hasn't moved and an npm version that hasn't changed aren't read again", async () => {
  const w = await world();
  await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:00:00Z") });
  w.calls.length = 0;
  await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:30:00Z") });
  assert.equal(w.calls.some((u) => u.includes("/git/trees/")), false, "the tree isn't read again");
  assert.equal(w.calls.some((u) => u.includes("registry.npmjs.org/noveo-fly/1.2.0")), false, "the version isn't read again");
  assert.equal(w.calls.some((u) => u.includes("downloads")), false, "downloads wait a day");
  assert.equal(w.data.get("index/meta.json").total, 2);
});
