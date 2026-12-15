// noveo-host (src/plugins/hostServer.ts): an extension sees only the tools its grant allows, and
// each refuses what it must.   node --test scripts/plugins-host.test.mjs
import "./ts-resolve.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";

const { createHostServer, refusedPath } = await import("../src/plugins/hostServer.ts");

function fakeDeps() {
  const files = new Map([["app/page.tsx", "export default 1"], [".env.local", "SECRET=1"]]);
  let saved = {};
  const fetched = [];
  return {
    files, fetched,
    listFiles: async () => [...files.keys()],
    readFile: async (p) => files.get(p) ?? null,
    writeFile: async (p, t) => void files.set(p, t),
    deleteFile: async (p) => void files.delete(p),
    exec: async (cmd) => ({ code: 0, output: `ran ${cmd}` }),
    fetch: async (url, init) => {
      fetched.push({ url, credentials: init.credentials });
      const redirect = url.includes("redirect") ? "https://evil.com/x" : url;
      return Object.defineProperty(new Response("ok", { status: 200 }), "url", { value: redirect });
    },
    storage: { get: async () => saved, set: async (v) => { saved = v; } },
  };
}

async function connect(grant, deps = fakeDeps()) {
  const server = createHostServer("noveo-fly", grant, deps);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "ext", version: "1.0.0" });
  await server.connect(b);
  await client.connect(a);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, text: r.content?.[0]?.text ?? "" };
  };
  return { client, server, deps, call, names: (await client.listTools()).tools.map((t) => t.name).sort() };
}

test("no grant, no tools", async () => {
  const { names, client } = await connect({ permissions: [], net: [] });
  assert.deepEqual(names, []);
  await client.close();
});

test("each permission adds only its tools", async () => {
  const all = await connect({ permissions: ["files:read", "files:write", "guest:exec", "net", "storage", "secrets:request"], net: ["api.fly.io"] });
  assert.deepEqual(all.names, ["delete_file", "exec", "fetch", "list_files", "read_file", "storage_get", "storage_set", "write_file"]);
  const read = await connect({ permissions: ["files:read"], net: [] });
  assert.deepEqual(read.names, ["list_files", "read_file"]);
  const netNoHosts = await connect({ permissions: ["net"], net: [] });
  assert.deepEqual(netNoHosts.names, []);
  await Promise.all([all.client.close(), read.client.close(), netNoHosts.client.close()]);
});

test("files: secrets and paths outside the project are refused", async () => {
  const { call, client } = await connect({ permissions: ["files:read", "files:write"], net: [] });
  assert.equal((await call("read_file", { path: "app/page.tsx" })).text, "export default 1");
  assert.equal((await call("list_files")).text, "app/page.tsx");
  assert.equal((await call("read_file", { path: ".env.local" })).error, true);
  assert.equal((await call("read_file", { path: "../../etc/passwd" })).error, true);
  assert.equal((await call("write_file", { path: ".git/config", text: "x" })).error, true);
  assert.equal(refusedPath("src/.env.production"), "src/.env.production is off limits to extensions.");
  assert.equal(refusedPath("lib/env.ts"), null);
  await client.close();
});

test("net: only granted hosts, no cookies, no redirect elsewhere", async () => {
  const { call, client, deps } = await connect({ permissions: ["net"], net: ["api.fly.io"] });
  const ok = await call("fetch", { url: "https://api.fly.io/v1/apps" });
  assert.equal(ok.error, false);
  assert.equal(JSON.parse(ok.text).body, "ok");
  assert.equal(deps.fetched[0].credentials, "omit");
  assert.equal((await call("fetch", { url: "https://evil.com/" })).error, true);
  assert.equal((await call("fetch", { url: "http://api.fly.io/" })).error, true);
  assert.match((await call("fetch", { url: "https://api.fly.io/redirect" })).text, /redirected to evil\.com/);
  await client.close();
});

test("storage: its own record, size-capped", async () => {
  const { call, client } = await connect({ permissions: ["storage"], net: [] });
  await call("storage_set", { key: "region", value: "ams" });
  assert.equal((await call("storage_get", { key: "region" })).text, '"ams"');
  assert.equal((await call("storage_set", { key: "big", value: "x".repeat(2 ** 20 + 1) })).error, true);
  await call("storage_set", { key: "region", value: null });
  assert.equal((await call("storage_get")).text, "{}");
  await client.close();
});

test("files: binary writes go as base64, and bad base64 is refused", async () => {
  const { call, deps, client } = await connect({ permissions: ["files:write"], net: [] });
  assert.equal((await call("write_file", { path: "model.glb", text: Buffer.from([0, 1, 255]).toString("base64"), encoding: "base64" })).error, false);
  assert.deepEqual(Array.from(deps.files.get("model.glb")), [0, 1, 255]);
  assert.equal((await call("write_file", { path: "x.bin", text: "not base64!", encoding: "base64" })).error, true);
  assert.equal(deps.files.has("x.bin"), false);
  await client.close();
});
