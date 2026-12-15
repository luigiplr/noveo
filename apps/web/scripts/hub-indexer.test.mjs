// The package hub's indexer (worker/hub/indexer.ts) against faked npm, GitHub, jsDelivr and
// packages.ecosyste.ms, and the git ref advertisement parser (worker/hub/gitRefs.ts).
//   node --test scripts/hub-indexer.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { runIndexer } = await import("../worker/hub/indexer.ts");
const { parseAdvertisement, parsePktLines } = await import("../worker/hub/gitRefs.ts");

const HEAD = "a".repeat(40);
const pkt = (s) => (s.length + 4).toString(16).padStart(4, "0") + s;
const advert = (head, branch = "main") =>
  pkt("# service=git-upload-pack\n") + "0000" +
  pkt(`${head} HEAD\0multi_ack thin-pack side-band symref=HEAD:refs/heads/${branch} object-format=sha1 agent=git/github-1\n`) +
  pkt(`${head} refs/heads/${branch}\n`) + pkt(`${"b".repeat(40)} refs/tags/v1\n`) + "0000";

// A real answer from github.com/octocat/Hello-World.git/info/refs, cut after its first refs.
const FIXTURE = readFileSync(new URL("./fixtures/git-info-refs.txt", import.meta.url), "latin1");

test("pkt-lines: lengths count themselves, flushes are dropped, bad lengths throw", () => {
  assert.deepEqual(parsePktLines("0009hello0000000aworld\n"), ["hello", "world\n"]);
  assert.throws(() => parsePktLines("zzzz"), /Not a pkt-line/);
  assert.throws(() => parsePktLines("00ffshort"), /runs past the end/);
});

test("the ref advertisement gives HEAD's sha and branch", () => {
  const a = parseAdvertisement(FIXTURE);
  assert.equal(a.head, "7fd1a60b01f91b314f59955a4e4d4e80d8edf11d");
  assert.equal(a.branch, "master");
  assert.equal(a.refs.get("refs/heads/master"), a.head);
  assert.equal(parseAdvertisement(advert(HEAD, "trunk")).branch, "trunk");
  assert.equal(parseAdvertisement(pkt("# service=git-upload-pack\n") + "0000" + "0000").head, null, "an empty repo");
});

const manifest = (name, over = {}) => ({ name, version: "1.0.0", description: `${name} does things`, keywords: ["noveo-package"], engines: { noveo: "^1.0.0" }, ...over });
const npmSearchUrl = "https://registry.npmjs.org/-/v1/search?text=keywords%3Anoveo-package&size=250&from=0";
const ghSearchUrl = (page) => `https://api.github.com/search/repositories?q=topic%3Anoveo-package%20fork%3Afalse%20archived%3Afalse&per_page=100&page=${page}`;

function world(over = {}) {
  let head = HEAD;
  const routes = {
    [npmSearchUrl]: { total: 2, objects: [
      { package: { name: "noveo-fly", version: "1.2.0", date: "2026-12-10T00:00:00Z", keywords: ["noveo-package"] } },
      { package: { name: "noveo-broken", version: "0.1.0", keywords: ["noveo-package"] } },
    ] },
    "https://registry.npmjs.org/noveo-fly/1.2.0": { ...manifest("noveo-fly", { version: "1.2.0", noveo: { displayName: "Fly" } }), dist: { integrity: "sha512-x", tarball: "https://registry.npmjs.org/noveo-fly/-/noveo-fly-1.2.0.tgz" } },
    "https://registry.npmjs.org/noveo-broken/0.1.0": { name: "noveo-broken", version: "0.1.0", engines: {}, dist: { integrity: "sha512-x", tarball: "https://registry.npmjs.org/x.tgz" } },
    "https://data.jsdelivr.com/v1/packages/npm/noveo-fly@1.2.0?structure=flat": { files: [{ name: "/package.json" }, { name: "/extensions/deploy.js" }, { name: "/skills/fly/SKILL.md" }] },
    "https://api.npmjs.org/downloads/point/last-month/noveo-fly": { downloads: 1234 },
    [ghSearchUrl(1)]: { total_count: 2, items: [
      { full_name: "ana/kits", owner: { login: "ana" }, name: "kits", fork: false, archived: false, stargazers_count: 42, description: "Ana's kits", pushed_at: "2026-12-12T00:00:00Z" },
      { full_name: "eve/fork", owner: { login: "eve" }, name: "fork", fork: true, archived: false },
    ] },
    ...over,
  };
  const calls = [];
  const fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u === "https://github.com/ana/kits.git/info/refs?service=git-upload-pack") return new Response(advert(head));
    if (u === `https://data.jsdelivr.com/v1/packages/gh/ana/kits@${head}?structure=flat`) {
      return Response.json({ files: ["/fly/package.json", "/fly/templates/blog/app/page.tsx", "/bad/package.json", "/web/package.json", "/node_modules/z/package.json"].map((name) => ({ name })) });
    }
    const raw = `https://raw.githubusercontent.com/ana/kits/${head}/`;
    if (u === `${raw}fly/package.json`) return Response.json(manifest("fly-kit", { author: "Ana <ana@x>", description: "" }));
    if (u === `${raw}bad/package.json`) return Response.json(manifest("Bad Name"));
    if (u === `${raw}web/package.json`) return Response.json({ name: "web", version: "1.0.0" });
    const r = routes[u];
    // Nothing is listed under today's keyword in this world: the searches answer empty, as npm and GitHub do.
    if (r === undefined && u.startsWith("https://registry.npmjs.org/-/v1/search?text=keywords%3Anoveo-plugin")) return Response.json({ objects: [], total: 0 });
    if (r === undefined && u.startsWith("https://api.github.com/search/repositories?q=topic%3Anoveo-plugin")) return Response.json({ items: [], total_count: 0 });
    if (r === undefined && u.startsWith("https://packages.ecosyste.ms/api/v1/keywords/noveo-plugin")) return Response.json({ packages: [] });
    if (r === undefined) return new Response("nope", { status: 404 });
    return r instanceof Response ? r.clone() : Response.json(r);
  };
  const data = new Map();
  const store = { getJson: async (k) => data.get(k) ?? null, putJson: async (k, v) => void data.set(k, structuredClone(v)) };
  return { fetch, store, data, calls, move: (sha) => { head = sha; } };
}

test("merges npm and GitHub without a token, keeps valid manifests only, writes the pages", async () => {
  const w = world();
  const r = await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:00:00Z") });
  assert.deepEqual([r.total, r.npm, r.git], [2, 1, 1]);
  assert.equal(w.calls.some((u) => u.startsWith("https://api.github.com/repos/")), false, "no per-repo API calls");
  assert.deepEqual(w.data.get("index/meta.json"), { generated: "2026-12-13T00:00:00.000Z", total: 2, pages: 1, pageSize: 200 });
  const [fly, kit] = w.data.get("index/page-1.json").entries;
  assert.equal(fly.source, "npm:noveo-fly@1.2.0");
  assert.equal(fly.downloads, 1234);
  assert.deepEqual(fly.types, ["tools", "skills"]);
  assert.equal(kit.id, "git:github.com/ana/kits/fly");
  assert.equal(kit.source, `git:github.com/ana/kits@${HEAD}/fly`);
  assert.equal(kit.author, "Ana");
  assert.equal(kit.stars, 42);
  assert.equal(kit.description, "Ana's kits", "the repo's description when the manifest has none");
  assert.deepEqual(kit.templates.map((t) => t.slug), ["fly-kit-blog"]);
});

test("nothing that hasn't moved is read again; a moved HEAD is", async () => {
  const w = world();
  await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:00:00Z") });
  w.calls.length = 0;
  await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T00:30:00Z") });
  assert.equal(w.calls.some((u) => u.includes("raw.githubusercontent.com") || u.includes("/plugins/gh/")), false);
  assert.equal(w.calls.some((u) => u.includes("registry.npmjs.org/noveo-fly/1.2.0")), false);
  assert.equal(w.calls.some((u) => u.includes("downloads")), false, "downloads wait a day");
  const moved = "c".repeat(40);
  w.move(moved);
  await runIndexer({ fetch: w.fetch, store: w.store, now: () => new Date("2026-12-13T01:00:00Z") });
  assert.equal(w.data.get("index/page-1.json").entries[1].source, `git:github.com/ana/kits@${moved}/fly`);
});

test("a rate-limited GitHub search skips GitHub this run and keeps the last listing", async () => {
  const w = world();
  await runIndexer({ fetch: w.fetch, store: w.store });
  const limited = world({ [ghSearchUrl(1)]: new Response("slow down", { status: 403 }) });
  for (const [k, v] of w.data) limited.data.set(k, v);
  const r = await runIndexer({ fetch: limited.fetch, store: limited.store });
  assert.deepEqual(r.skipped, ["github"]);
  assert.equal(r.git, 1);
  assert.equal(limited.calls.some((u) => u.includes("info/refs")), false);
});

test("npm's search down: packages.ecosyste.ms lists them instead", async () => {
  const w = world({
    [npmSearchUrl]: new Response("down", { status: 503 }),
    "https://packages.ecosyste.ms/api/v1/keywords/noveo-package?per_page=1000": { packages: [
      { name: "noveo-fly", ecosystem: "npm", latest_release_number: "1.2.0", latest_release_published_at: "2026-12-10T00:00:00Z" },
      { name: "other", ecosystem: "pypi", latest_release_number: "1.0" },
    ] },
  });
  const r = await runIndexer({ fetch: w.fetch, store: w.store });
  assert.equal(r.npm, 1);
  assert.equal(w.data.get("index/page-1.json").entries[0].source, "npm:noveo-fly@1.2.0");
});
