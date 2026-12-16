// The asset host (src/assetHost.ts): which same-origin paths map to it, and how the deploy decides
// what to upload (scripts/upload-assets.mjs) without a network.
//   node --test scripts/asset-host.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASSET_ORIGIN, assetUrl, onAssetHost, sitePath } from "../src/assetHost.ts";
import { contentType, folderFiles, md5OfEtag, planUpload, siteKey } from "./upload-assets.mjs";
import { serveSiteFile } from "../worker/siteFiles.ts";

const HOST = "https://assets.test";

test("a bake's pieces and a pack's parts are on the asset host; the lists that name them aren't", () => {
  for (const p of ["/unk/20261215T053636/blocks/12", "/unk/20261215T053636/snap/0", "/unk/20261215T053636/index.json", "/unk/20261215T053636/boot.json", "/unk/20261215T053636/alpine.erofs", "/harness/claude-2.1.332/0", "/harness/pi-1.7.0/index.json"]) {
    assert.ok(onAssetHost(p), p);
  }
  for (const p of ["/unk/disk.json", "/unk/data-20261215T053636.img", "/unk/alpine.erofs", "/unk/next-20261215T053636.snap.gz", "/harness/index.json", "/unk/", "/unk/20261215T053636/", "/assets/a.js", "/app"]) {
    assert.ok(!onAssetHost(p), p);
  }
});

test("assetUrl maps a piece's path to the asset host, and leaves the rest (and dev) alone", () => {
  assert.equal(assetUrl("/unk/v1/blocks/3", HOST), `${HOST}/unk/v1/blocks/3`);
  assert.equal(assetUrl("https://noveo.dev/harness/codex-1/0", HOST), `${HOST}/harness/codex-1/0`);
  assert.equal(assetUrl("/unk/v1/blocks/3?x=1", HOST), `${HOST}/unk/v1/blocks/3?x=1`);
  assert.equal(assetUrl("/unk/disk.json", HOST), "/unk/disk.json");
  assert.equal(assetUrl("/unk/v1/blocks/3", ""), "/unk/v1/blocks/3", "dev: this origin");
  assert.equal(sitePath(`${HOST}/unk/v1/snap/2`, HOST), "/unk/v1/snap/2");
  assert.equal(sitePath("https://noveo.dev/unk/v1/snap/2", HOST), "https://noveo.dev/unk/v1/snap/2");
  assert.ok(ASSET_ORIGIN.startsWith("https://") && !ASSET_ORIGIN.endsWith("/"));
});

test("objects are stored with the type their loader needs", () => {
  assert.equal(contentType("assets/duckdb-coi-0123456789abcdef.wasm"), "application/wasm");
  assert.equal(contentType("unk/v1/index.json"), "application/json");
  assert.equal(contentType("unk/v1/blocks/3"), "application/octet-stream");
  assert.equal(contentType("site/_next/static/chunks/a.js"), "text/javascript");
  assert.equal(contentType("site/_next/static/css/a.css"), "text/css", "a stylesheet with another type doesn't apply");
  assert.equal(contentType("site/_next/static/media/a.woff2"), "font/woff2");
  assert.equal(md5OfEtag('"0cc175b9c0f1b6a831c399e269772661"'), "0cc175b9c0f1b6a831c399e269772661");
  assert.equal(md5OfEtag('W/"ABC"'), "abc");
  assert.equal(md5OfEtag(null), null);
});

const f = (key, md5) => ({ key, md5, file: `/x/${key}` });
const remoteOf = (map) => async (key) => map.get(key) ?? null;

test("a new bake uploads everything, its index last", async () => {
  const files = [f("unk/v2/index.json", "i"), f("unk/v2/blocks/0", "a"), f("unk/v2/snap/0", "b")];
  const { upload, seal, skipped } = await planUpload(files, remoteOf(new Map()));
  assert.deepEqual(upload.map((x) => x.key), ["unk/v2/blocks/0", "unk/v2/snap/0"]);
  assert.deepEqual(seal.map((x) => x.key), ["unk/v2/index.json"]);
  assert.equal(skipped, 0);
});

test("what's there with the same MD5 is skipped; a file added later to a sealed folder goes up", async () => {
  const files = [f("unk/v1/index.json", "i"), f("unk/v1/blocks/0", "a"), f("unk/v1/boot.json", "t"), f("assets/x-1.wasm", "w")];
  const remote = new Map([["unk/v1/index.json", "i"], ["unk/v1/blocks/0", "a"], ["assets/x-1.wasm", "w"]]);
  const { upload, seal, skipped } = await planUpload(files, remoteOf(remote));
  assert.deepEqual(upload.map((x) => x.key), ["unk/v1/boot.json"]);
  assert.deepEqual(seal, []);
  assert.equal(skipped, 3);
});

test("a cut-short upload (no index yet) is finished, and a differing piece in it uploaded again", async () => {
  const files = [f("harness/pi-1/index.json", "i"), f("harness/pi-1/0", "a"), f("harness/pi-1/1", "b")];
  const remote = new Map([["harness/pi-1/0", "old"]]);
  const { upload, seal } = await planUpload(files, remoteOf(remote));
  assert.deepEqual(upload.map((x) => x.key), ["harness/pi-1/0", "harness/pi-1/1"]);
  assert.deepEqual(seal.map((x) => x.key), ["harness/pi-1/index.json"]);
});

test("a folder in use is never changed: a differing piece or index stops the deploy", async () => {
  const remote = new Map([["unk/v1/index.json", "i"], ["unk/v1/blocks/0", "a"]]);
  await assert.rejects(planUpload([f("unk/v1/index.json", "i"), f("unk/v1/blocks/0", "z")], remoteOf(remote)), /immutable/);
  await assert.rejects(planUpload([f("unk/v1/index.json", "j"), f("unk/v1/blocks/0", "a")], remoteOf(remote)), /immutable/);
  // Another folder's index doesn't seal this one.
  const other = new Map([["unk/v1/index.json", "i"], ["unk/v10/blocks/0", "old"]]);
  const { upload } = await planUpload([f("unk/v1/index.json", "i"), f("unk/v10/index.json", "k"), f("unk/v10/blocks/0", "a")], remoteOf(other));
  assert.deepEqual(upload.map((x) => x.key), ["unk/v10/blocks/0"]);
});

test("folderFiles lists a folder under its prefix, with forward slashes", () => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-assets-test-"));
  try {
    mkdirSync(join(dir, "blocks"));
    writeFileSync(join(dir, "blocks", "3"), "x");
    writeFileSync(join(dir, "index.json"), "{}");
    writeFileSync(join(dir, ".DS_Store"), "");
    assert.deepEqual(folderFiles("unk/v1/", dir).map((x) => x.key), ["unk/v1/blocks/3", "unk/v1/index.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a newer deploy's site file the static assets lack comes from the asset host, under site/", async () => {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("/missing.js")) return new Response(null, { status: 404 });
    return new Response("x", { headers: { "content-type": "text/javascript", etag: '"e"' } });
  };
  try {
    const at = (p, method = "GET") => serveSiteFile(new Request(`https://noveo.dev${p}`, { method }), new URL(`https://noveo.dev${p}`), ASSET_ORIGIN);
    const res = await at("/_next/static/chunks/DX_mRexQ.js");
    assert.equal(res?.status, 200);
    assert.equal(res.headers.get("content-type"), "text/javascript");
    assert.match(res.headers.get("cache-control"), /immutable/);
    assert.equal(asked.at(-1), `${ASSET_ORIGIN}/${siteKey("/_next/static/chunks/DX_mRexQ.js")}`);
    assert.equal(await at("/_next/static/chunks/missing.js"), null, "not there either: the Worker's 404");
    const before = asked.length;
    for (const p of ["/app", "/unk/v1/blocks/3", "/_next/static/", "/assets/%2e%2e/x"]) assert.equal(await at(p), null, p);
    assert.equal(await at("/assets/a.js", "POST"), null);
    assert.equal(asked.length, before, "nothing else is fetched");
  } finally {
    globalThis.fetch = real;
  }
});
