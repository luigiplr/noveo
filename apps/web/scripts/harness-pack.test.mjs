// Packed harness installs: the browser verifies and decompresses into a guest memfd; the
// fallback still downloads parts concurrently and unpacks a real tar with the guest's script.
//   node --test scripts/harness-pack.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { constants, zstdCompressSync } from "node:zlib";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { stagePack } from "../src/harness/downloadPack.ts";
import { UNPACK } from "../src/harness/unpack.ts";

const sum = (bytes) => createHash("sha512").update(bytes).digest("hex");
const packOf = (plain, parts = 1) => {
  const packed = zstdCompressSync(plain, { params: { [constants.ZSTD_c_windowLog]: 27 } });
  return { packed, pack: { version: "1", base: "https://noveo.test/pack/", size: packed.length, unpacked: plain.length, sha512: sum(packed), parts, windowLog: 27 } };
};

test("the browser checks and decompresses a pack into one guest file", async (t) => {
  const plain = new TextEncoder().encode("a checked harness tar\n");
  const { packed, pack } = packOf(plain);
  const oldLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { value: { origin: "https://noveo.test" }, configurable: true });
  t.after(() => oldLocation ? Object.defineProperty(globalThis, "location", oldLocation) : delete globalThis.location);
  t.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(String(input), `${pack.base}0`);
    return new Response(packed);
  });
  let stored, closed = false;
  const shm = { create: async (name, size) => {
    stored = new Uint8Array(size);
    return {
      write: async (at, bytes) => stored.set(bytes, at),
      close: async () => { closed = true; },
    };
  } };
  const progress = [];
  const staged = await stagePack(shm, pack, new AbortController().signal, (n) => progress.push(n));
  assert.equal(staged.path, "/dev/shm/" + staged.path.split("/").at(-1));
  assert.deepEqual(stored, plain);
  assert.deepEqual(progress, [packed.length]);
  assert.equal(closed, false);
  await staged.file.close();
  assert.equal(closed, true);
});

test("streamed bytes advance before the honest preparing state", async (t) => {
  const { packed, pack } = packOf(new TextEncoder().encode("streamed progress"));
  Object.defineProperty(globalThis, "location", { value: { origin: "https://noveo.test" }, configurable: true });
  t.after(() => delete globalThis.location);
  const half = Math.floor(packed.length / 2);
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({ start: (ctl) => {
    setTimeout(() => {
      ctl.enqueue(packed.subarray(0, half));
      setTimeout(() => { ctl.enqueue(packed.subarray(half)); ctl.close(); }, 120);
    }, 120);
  } })));
  const shm = { create: async (_name, size) => {
    const stored = new Uint8Array(size);
    return { write: async (at, bytes) => stored.set(bytes, at), close: async () => {} };
  } };
  const events = [];
  await stagePack(shm, pack, new AbortController().signal, (bytes, preparing) => events.push({ bytes, preparing: !!preparing }));
  assert.deepEqual(events, [
    { bytes: half, preparing: false },
    { bytes: packed.length, preparing: false },
    { bytes: packed.length, preparing: true },
  ]);
});

test("a bad pack hash never creates a guest file", async (t) => {
  const { packed, pack } = packOf(new TextEncoder().encode("checked"));
  pack.sha512 = "0".repeat(128);
  Object.defineProperty(globalThis, "location", { value: { origin: "https://noveo.test" }, configurable: true });
  t.after(() => delete globalThis.location);
  t.mock.method(globalThis, "fetch", async () => new Response(packed));
  let created = false;
  await assert.rejects(stagePack({ create: async () => { created = true; } }, pack, new AbortController().signal, () => {}), /checksum/);
  assert.equal(created, false);
});

test("the proxy fallback fetches three parts together and verifies the unpacked tar", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-pack-test-"));
  const server = createServer();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  try {
    mkdirSync(join(dir, "source/package/bin"), { recursive: true });
    writeFileSync(join(dir, "source/package/bin/run"), "correct output\n");
    const tar = spawnSync("tar", ["-cf", "pack.tar", "-C", "source", "."], { cwd: dir });
    assert.equal(tar.status, 0, String(tar.stderr));
    const plain = readFileSync(join(dir, "pack.tar"));
    const { packed, pack } = packOf(plain, 3);
    const cuts = [0, 3, packed.length - 2, packed.length];
    const pieces = cuts.slice(0, -1).map((at, i) => packed.subarray(at, cuts[i + 1]));
    let active = 0, most = 0;
    server.on("request", (req, res) => {
      active++;
      most = Math.max(most, active);
      res.on("finish", () => active--);
      setTimeout(() => res.end(pieces[Number(req.url.slice(1))]), 40);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}/`;
    const script = join(dir, "unpack.mjs"), out = join(dir, "out"), progress = join(dir, "progress");
    writeFileSync(script, UNPACK);
    mkdirSync(out);
    const child = spawn(process.execPath, [script, base, "3", pack.sha512, "27", progress], { cwd: out });
    let stderr = "";
    child.stderr.on("data", (b) => { stderr += b; });
    const code = await new Promise((r) => child.on("close", r));
    assert.equal(code, 0, stderr);
    assert.equal(readFileSync(join(out, "package/bin/run"), "utf8"), "correct output\n");
    assert.equal(Number(readFileSync(progress, "utf8")), packed.length);
    assert.equal(most, 3);
  } finally {
    server.close();
  }
});
