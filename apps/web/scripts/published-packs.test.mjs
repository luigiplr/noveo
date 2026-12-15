// scripts/published-packs.mjs: a published pack is downloaded and checked, a missing one is left to pack-harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchPublishedPack, packMatches } from "./published-packs.mjs";

const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
const sha512 = createHash("sha512").update(parts[0]).update(parts[1]).digest("hex");
const index = { id: "pi", version: "1.0.0", size: 5, sha512, parts: 2 };

function host(files) {
  return async (url) => (url in files ? new Response(files[url]) : new Response("no", { status: 404 }));
}

test("parts match only their index's size and checksum", () => {
  assert.equal(packMatches(index, parts), true);
  assert.equal(packMatches(index, [parts[0]]), false);
  assert.equal(packMatches({ ...index, sha512: "0".repeat(128) }, parts), false);
});

test("a published pack is downloaded into place; a missing one isn't", async () => {
  const dir = mkdtempSync(join(tmpdir(), "packs-"));
  try {
    const base = "https://assets.test/harness/pi-1.0.0/";
    const fetch = host({ [`${base}index.json`]: JSON.stringify(index), [`${base}0`]: parts[0], [`${base}1`]: parts[1] });
    assert.equal(await fetchPublishedPack("https://assets.test", "pi-1.0.0", dir, fetch), true);
    assert.deepEqual([...readFileSync(join(dir, "pi-1.0.0", "1"))], [4, 5]);
    assert.equal(JSON.parse(readFileSync(join(dir, "pi-1.0.0", "index.json"), "utf8")).sha512, sha512);
    assert.equal(await fetchPublishedPack("https://assets.test", "codex-9.9.9", dir, fetch), false);
    assert.equal(existsSync(join(dir, "codex-9.9.9")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a part that doesn't match its checksum throws and leaves nothing behind", async () => {
  const dir = mkdtempSync(join(tmpdir(), "packs-"));
  try {
    const base = "https://assets.test/harness/pi-1.0.0/";
    const fetch = host({ [`${base}index.json`]: JSON.stringify(index), [`${base}0`]: parts[0], [`${base}1`]: new Uint8Array([9, 9]) });
    await assert.rejects(fetchPublishedPack("https://assets.test", "pi-1.0.0", dir, fetch), /checksum/);
    assert.equal(existsSync(join(dir, "pi-1.0.0")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
