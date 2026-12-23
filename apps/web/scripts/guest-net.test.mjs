// The guest's network without a browser or a VM: the page's half (src/guestFetch.ts) against a
// fake fetch, and the guest's proxy (packages/guest/net/proxy.mjs) run on this machine with a stand-in for
// the host command, driven by curl. A second or two, one process at a time.
//   node --test scripts/guest-net.test.mjs        (needs curl)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { answerGuest, parseHead, safelisted, sendable, simpleVariant, targetUrl } from "../src/guestFetch.ts";

const root = fileURLToPath(new URL("..", import.meta.url)); // apps/web
const guest = fileURLToPath(new URL("../../../packages/guest/", import.meta.url));

test("an https page fetches plain http as https, except on loopback", () => {
  assert.equal(targetUrl("http://registry.npmjs.org/react", true), "https://registry.npmjs.org/react");
  assert.equal(targetUrl("http://example.com:80/x", true), "https://example.com/x");
  assert.equal(targetUrl("http://localhost:8080/x", true), "http://localhost:8080/x");
  assert.equal(targetUrl("http://127.0.0.1/x", true), "http://127.0.0.1/x");
  assert.equal(targetUrl("http://example.com/x", false), "http://example.com/x");
  // Private addresses are allowed (the visitor's own network); only the scheme is at stake.
  assert.equal(targetUrl("https://192.168.1.10/x", true), "https://192.168.1.10/x");
});

test("the head is checked", () => {
  assert.deepEqual(parseHead('{"method":"GET","url":"https://a.example/x","headers":[["accept","*/*"]]}'), { method: "GET", url: "https://a.example/x", headers: [["accept", "*/*"]] });
  for (const bad of [
    '{"method":"CONNECT","url":"https://a.example/","headers":[]}',
    '{"method":"get","url":"https://a.example/","headers":[]}',
    '{"method":"GET","url":"file:///etc/passwd","headers":[]}',
    '{"method":"GET","url":"https://a.example/","headers":[["a",1]]}',
    "not json",
  ]) assert.throws(() => parseHead(bad), bad);
});

test("hop-by-hop, browser-owned and cookie headers stay behind", () => {
  const sent = sendable("GET", [["Host", "a"], ["Connection", "keep-alive"], ["Cookie", "s=1"], ["User-Agent", "curl"], ["Proxy-Authorization", "x"], ["If-None-Match", '"e"'], ["Accept", "*/*"], ["Authorization", "Bearer t"]]);
  assert.deepEqual(sent, [["accept", "*/*"], ["authorization", "Bearer t"]]);
  // A write keeps its preconditions.
  assert.deepEqual(sendable("PUT", [["If-Match", '"e"']]), [["if-match", '"e"']]);
  // A range for a version If-Range names is dropped with it: the whole body comes instead.
  assert.deepEqual(sendable("GET", [["Range", "bytes=0-9"], ["If-Range", '"e"']]), []);
});

test("a GET retries without a preflight only when nothing that matters is dropped", () => {
  assert.equal(safelisted("accept", "application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8, */*"), true);
  assert.equal(safelisted("content-type", "application/json"), false);
  assert.equal(safelisted("range", "bytes=0-"), true);
  assert.equal(safelisted("range", "bytes=0-1,4-5"), false);
  assert.deepEqual(simpleVariant("GET", [["accept", "*/*"], ["npm-command", "install"]]), [["accept", "*/*"]]);
  assert.equal(simpleVariant("GET", [["accept", "*/*"]]), null, "already simple");
  assert.equal(simpleVariant("GET", [["authorization", "Bearer t"], ["x-a", "1"]]), null, "never drops credentials");
  assert.equal(simpleVariant("POST", [["x-a", "1"]]), null);
});

/** Runs the host command's half against `fetch`, as unkernel would hand it a guest process. */
async function run(requestBytes, deps) {
  const chunks = [];
  const stdin = new ReadableStream({ start(c) { c.enqueue(requestBytes); c.close(); } });
  const stdout = new WritableStream({ write(c) { chunks.push(typeof c === "string" ? new TextEncoder().encode(c) : c); } });
  await answerGuest({ stdin, stdout, signal: new AbortController().signal }, { secure: true, blocked: (url) => `${new URL(url).host} blocks browser requests; pair Noveo Relay to reach it.`, ...deps });
  const all = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  const nl = all.indexOf(10);
  return { head: JSON.parse(all.subarray(0, nl).toString()), body: all.subarray(nl + 1).toString() };
}

test("the answer streams back with its head; a blocked site gets one line", async () => {
  const seen = [];
  const ok = await run(new TextEncoder().encode('{"method":"POST","url":"http://api.example/v1","headers":[["content-type","application/json"],["cookie","x"]]}\n{"a":1}'), {
    fetch: async (url, init) => {
      seen.push({ url, init });
      return new Response("hello", { status: 201, headers: { "content-type": "text/plain", "content-encoding": "gzip", "x-a": "1" } });
    },
    beyond: async () => assert.fail("not needed"),
  });
  assert.equal(seen[0].url, "https://api.example/v1");
  assert.equal(seen[0].init.credentials, "omit");
  assert.equal(new TextDecoder().decode(seen[0].init.body), '{"a":1}');
  assert.deepEqual(seen[0].init.headers, [["content-type", "application/json"]]);
  assert.equal(ok.head.status, 201);
  assert.ok(!ok.head.headers.some(([k]) => k === "content-encoding"), "the body comes decoded");
  assert.equal(ok.body, "hello");

  const tries = [];
  const blocked = await run(new TextEncoder().encode('{"method":"GET","url":"https://blocked.example/","headers":[["accept","*/*"],["npm-session","1"]]}\n'), {
    fetch: async (_url, init) => { tries.push(init.headers.length); throw new TypeError("Failed to fetch"); },
    beyond: async () => { tries.push("beyond"); throw new Error("no relay"); },
  });
  assert.deepEqual(tries, [2, 1, "beyond"], "full headers, then without a preflight, then the extension or Relay");
  assert.equal(blocked.head.status, 502);
  assert.equal(blocked.body, "blocked.example blocks browser requests; pair Noveo Relay to reach it.\n");
});

test("a paired Relay is the guest HTTP default, without a direct browser attempt", async () => {
  const answer = await run(new TextEncoder().encode('{"method":"GET","url":"https://api.example/v1","headers":[["authorization","Bearer t"]]}\n'), {
    preferBeyond: () => true,
    fetch: async () => assert.fail("the browser must not be tried"),
    beyond: async (_url, init) => {
      assert.deepEqual(init.headers, [["authorization", "Bearer t"]]);
      return new Response("through relay");
    },
  });
  assert.equal(answer.head.status, 200);
  assert.equal(answer.body, "through relay");
});

test("Claude OAuth keeps its Claude Code user agent on the extension or Relay", async () => {
  const answer = await run(new TextEncoder().encode('{"method":"POST","url":"https://api.anthropic.com/v1/messages?beta=true","headers":[["authorization","Bearer sk-ant-oat01-test"],["user-agent","claude-cli/2.1.322 (external, pi)"],["anthropic-beta","oauth-2025-04-20"],["content-type","application/json"]]}\n{}'), {
    fetch: async () => assert.fail("a browser cannot send the Claude Code user agent"),
    beyond: async (_url, init) => {
      assert.deepEqual(init.headers, [
        ["authorization", "Bearer sk-ant-oat01-test"],
        ["anthropic-beta", "oauth-2025-04-20"],
        ["content-type", "application/json"],
        ["anthropic-dangerous-direct-browser-access", "true"],
        ["user-agent", "claude-cli/2.1.322 (external, pi)"],
      ]);
      return new Response("through relay");
    },
  });
  assert.equal(answer.head.status, 200);
  assert.equal(answer.body, "through relay");
});

test("the guest's proxy: https and http through the page, curl sees the blocked line", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-net-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The page, played by a server here: it answers what the stand-in host command forwards.
  const page = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(`${req.method} ${req.headers["x-target"]} ${body}`);
    });
  });
  await new Promise((r) => page.listen(0, "127.0.0.1", r));
  t.after(() => page.close());
  const fake = join(dir, "noveo-net-fetch");
  writeFileSync(fake, `#!/usr/bin/env node
import { answerGuest } from ${JSON.stringify(join(root, "src/guestFetch.ts"))};
const { Readable, Writable } = await import("node:stream");
await answerGuest({ stdin: Readable.toWeb(process.stdin), stdout: Writable.toWeb(process.stdout), signal: new AbortController().signal }, {
  secure: true,
  blocked: (url) => new URL(url).host + " blocks browser requests; pair Noveo Relay to reach it.",
  fetch: async (url, init) => {
    if (url.includes("blocked.example")) throw new TypeError("Failed to fetch");
    return fetch("http://127.0.0.1:${page.address().port}/", { ...init, headers: [...init.headers, ["x-target", url]] });
  },
  beyond: async () => { throw new Error("no relay"); },
});
`);
  chmodSync(fake, 0o755);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proxy = spawn(process.execPath, [join(guest, "net/proxy.mjs")], { env: { ...process.env, NOVEO_NET_PORT: String(port), NOVEO_NET_DIR: join(dir, "cfg"), NOVEO_NET_RUN: join(dir, "run"), NOVEO_NET_FETCH: fake }, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => proxy.kill());
  await new Promise((resolve, reject) => { proxy.stdout.once("data", resolve); proxy.once("exit", reject); });
  assert.ok(existsSync(join(dir, "run/proxy.pid")));
  assert.match(readFileSync(join(dir, "cfg/ca.pem"), "utf8"), /BEGIN CERTIFICATE/);

  // Async: the page above answers in this same process.
  const curl = async (...args) => (await promisify(execFile)("curl", ["-sS", "--proxy", `http://127.0.0.1:${port}`, "--cacert", join(dir, "cfg/ca.pem"), ...args], { encoding: "utf8", timeout: 20_000 })).stdout;
  assert.equal(await curl("https://registry.example/react?x=1"), "GET https://registry.example/react?x=1 ");
  assert.equal(await curl("-X", "POST", "-d", "hi", "https://api.example:8443/v1"), "POST https://api.example:8443/v1 hi");
  // Plain http from an https page goes as https.
  assert.equal(await curl("http://plain.example/a"), "GET https://plain.example/a ");
  // Two hosts, one connection each: a leaf per host, signed by the disk's CA.
  assert.equal(await curl("https://other.example/"), "GET https://other.example/ ");
  assert.equal(await curl("https://blocked.example/x"), "blocked.example blocks browser requests; pair Noveo Relay to reach it.\n");
  await assert.rejects(curl("-f", "https://blocked.example/x"), /returned error: 502/);
});

test("two proxies starting together leave the CA that is served", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "noveo-net-race-"));
  const port = await new Promise((resolve) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const env = { ...process.env, NOVEO_NET_PORT: String(port), NOVEO_NET_DIR: join(dir, "cfg"), NOVEO_NET_RUN: join(dir, "run"), NOVEO_NET_FETCH: "/usr/bin/false" };
  const both = [0, 1].map(() => spawn(process.execPath, [join(guest, "net/proxy.mjs")], { env, stdio: ["ignore", "pipe", "ignore"] }));
  t.after(() => { for (const p of both) p.kill(); rmSync(dir, { recursive: true, force: true }); });
  // One listens and says so, the other finds the port taken and leaves.
  const ends = await Promise.all(both.map((p) => new Promise((resolve) => {
    p.stdout.once("data", () => resolve("listening"));
    p.once("exit", () => resolve("left"));
  })));
  assert.deepEqual(ends.sort(), ["left", "listening"]);
  // The stand-in answers nothing, so the page's 502 comes back, over a certificate curl trusts.
  const { stdout } = await promisify(execFile)("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "--cacert", join(dir, "cfg/ca.pem"), "-x", `http://127.0.0.1:${port}`, "https://a.example/"]);
  assert.equal(stdout, "502");
});
