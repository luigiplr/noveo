// Runs the built extension (extensions/sculta.js) as Noveo's sandbox would, in Node: a stub
// parent window, noveoHost with the package's WebAssembly, and a noveo-host that keeps written
// files in a Map. One model is built, rendered and exported.   npm run build && node test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const target = new EventTarget();
globalThis.addEventListener = target.addEventListener.bind(target);
const fromServer = [];
const parent = { postMessage: (m) => fromServer.push(m) };
globalThis.parent = parent;
const written = new Map();

globalThis.noveoHost = {
  wasm: async (p) => WebAssembly.compile(readFileSync(new URL(`./extensions/${p}`, import.meta.url))),
  file: async () => { throw new Error("unused"); },
  transport() {
    const t = { async start() {}, async close() {} };
    t.send = async (m) => {
      if (m.id === undefined) return;
      const reply = (result) => queueMicrotask(() => t.onmessage({ jsonrpc: "2.0", id: m.id, result }));
      if (m.method === "initialize") return reply({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "noveo-host", version: "1" } });
      if (m.method === "tools/list") return reply({ tools: [{ name: "write_file" }] });
      if (m.method === "tools/call") {
        const { path, text, encoding } = m.params.arguments;
        written.set(path, encoding === "base64" ? Buffer.from(text, "base64") : text);
        return reply({ content: [{ type: "text", text: `Wrote ${path}.` }] });
      }
    };
    return t;
  },
};

await import("./extensions/sculta.js");
let seq = 0;
const rpc = async (method, params) => {
  const id = ++seq;
  target.dispatchEvent(Object.assign(new Event("message"), { source: parent, data: { jsonrpc: "2.0", id, method, params } }));
  for (let i = 0; i < 500; i++) {
    const r = fromServer.find((m) => m.id === id);
    if (r) return r;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error(`${method}: no answer`);
};

test("lists the four tools, with the language in eval's description", async () => {
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "sculta");
  const { tools } = (await rpc("tools/list", {})).result;
  assert.deepEqual(tools.map((t) => t.name), ["eval", "inspect", "tx", "export"]);
  assert.match(tools[0].description, /box/);
});

test("eval builds a part and writes .glb, .png and .svg into the project", async () => {
  const r = (await rpc("tools/call", { name: "eval", arguments: { code: "plate = box(4, 2, 0.4) | cut(cyl(0.5, 1))", out: ["out/plate.glb", "out/plate.png", "out/plate.svg"], size: 128 } })).result;
  assert.equal(r.isError, undefined, r.content[0].text);
  assert.equal(written.get("out/plate.glb").subarray(0, 4).toString(), "glTF");
  assert.deepEqual([...written.get("out/plate.png").subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.match(written.get("out/plate.svg"), /<svg/);
  assert.equal(r.content[1].type, "image");
});

test("a bad script is an error, and the session stays usable", async () => {
  const bad = (await rpc("tools/call", { name: "eval", arguments: { code: "nope(" } })).result;
  assert.equal(bad.isError, true);
  const ok = (await rpc("tools/call", { name: "inspect", arguments: {} })).result;
  assert.equal(ok.isError, undefined);
});
