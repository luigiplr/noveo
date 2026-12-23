#!/usr/bin/env node
// The guest's network proxy. HTTP_PROXY and HTTPS_PROXY point every program in the guest
// here (the page sets them at boot: src/guestNet.ts), so npm, pnpm, curl, git, pip and
// Node's fetch() use ordinary https:// URLs.
//
// The tab's Linux has no sockets to the internet of its own. Each request goes to the page
// instead, through the host command noveo-net-fetch, and the page makes it with its own
// fetch() (src/net.ts netFetch: the browser first, then the paired Noveo Relay). HTTPS is
// opened here with a certificate from this disk's own CA (certs.mjs), which the guest trusts.
//
// With Noveo Relay's Wisp server the guest has real sockets: in "direct" mode a CONNECT
// becomes a plain tunnel (TLS end to end, nothing opened here) and plain HTTP goes straight
// to the server; only when that connection fails does the request go through the page.
//
// Hand-rolled on Node's http and tls on purpose: mockttp brings GraphQL, a WebSocket server
// and some 60 packages and buffers bodies in its callbacks; http-mitm-proxy has had no release
// since 2023 and makes RSA keys in JavaScript (node-forge), which takes seconds per host on the
// emulated CPU. What a library is needed for, X.509, comes from @peculiar/x509.
//
// Nothing here logs URLs' queries, headers or bodies.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import { leafMaker, loadOrCreateCa } from "./certs.mjs";

const PORT = Number(process.env.NOVEO_NET_PORT || 41800);
const DIR = process.env.NOVEO_NET_DIR || join(homedir(), ".config/noveo-net");
const RUN = process.env.NOVEO_NET_RUN || "/tmp/noveo-net";
const FETCH = process.env.NOVEO_NET_FETCH || "/run/kw/bin/noveo-net-fetch";
const MAX_BODY = 512 * 2 ** 20;
const CONNECT_MS = 8000;
// Hop-by-hop headers (RFC 9110 7.6.1) and the proxy's own: never forwarded.
const HOP = new Set(["connection", "keep-alive", "proxy-connection", "proxy-authorization", "proxy-authenticate", "te", "trailer", "transfer-encoding", "upgrade"]);

let leaf; // set once this process holds the port (below)
const secure = new Map();
async function contextFor(host) {
  let ctx = secure.get(host);
  if (!ctx) {
    const { certPem, keyPem } = await leaf(host);
    ctx = tls.createSecureContext({ cert: certPem, key: keyPem });
    secure.set(host, ctx);
    if (secure.size > 512) secure.delete(secure.keys().next().value);
  }
  return ctx;
}

/** "direct" when the guest has real sockets (Noveo Relay's Wisp server), else "gateway". Re-read when the page rewrites it. */
let mode = "gateway", modeStamp = -1;
function currentMode() {
  try {
    const st = statSync(join(DIR, "mode"));
    if (st.mtimeMs !== modeStamp) {
      modeStamp = st.mtimeMs;
      mode = readFileSync(join(DIR, "mode"), "utf8").trim() === "direct" ? "direct" : "gateway";
    }
  } catch { mode = "gateway"; }
  return mode;
}

const line = (s) => s.replace(/[\r\n]+/g, " ").slice(0, 300);
function fail(res, status, message) {
  if (res.headersSent) return void res.destroy();
  const body = line(message) + "\n";
  res.writeHead(status, line(message), { "content-type": "text/plain; charset=utf-8", "content-length": Buffer.byteLength(body), "x-noveo-net": "error" });
  res.end(body);
}

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") { req.resume(); return null; }
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("The request body is over 512 MiB."), { status: 413 });
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

function headerPairs(req) {
  const out = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const k = req.rawHeaders[i].toLowerCase();
    if (!HOP.has(k) && k !== "host" && k !== "content-length") out.push([k, req.rawHeaders[i + 1]]);
  }
  return out;
}

/** The request through the page (noveo-net-fetch): a JSON head line, then the body, both ways. */
function viaPage(req, res, url, body) {
  const child = spawn(FETCH, [], { stdio: ["pipe", "pipe", "ignore"] });
  let answered = false;
  const stop = () => { if (child.exitCode === null) child.kill("SIGTERM"); };
  res.on("close", () => { if (!res.writableFinished) stop(); });
  child.on("error", (e) => {
    if (answered) return res.destroy();
    answered = true;
    fail(res, 502, e.code === "ENOENT" ? "The network isn't set up in this tab yet. Reload the page." : `The network failed: ${e.message}`);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(Buffer.concat([Buffer.from(JSON.stringify({ method: req.method, url, headers: headerPairs(req) }) + "\n"), body ?? Buffer.alloc(0)]));
  let head = Buffer.alloc(0);
  const onData = (chunk) => {
    head = Buffer.concat([head, chunk]);
    const nl = head.indexOf(10);
    if (nl < 0) {
      if (head.length > 1 << 20) { child.stdout.off("data", onData); stop(); answered = true; fail(res, 502, "The page sent a bad answer."); }
      return;
    }
    child.stdout.off("data", onData);
    child.stdout.pause();
    let meta;
    try { meta = JSON.parse(head.subarray(0, nl).toString("utf8")); } catch { answered = true; stop(); return fail(res, 502, "The page sent a bad answer."); }
    answered = true;
    const headers = {};
    for (const [k, v] of meta.headers ?? []) {
      if (HOP.has(k) || k === "content-length" || k === "content-encoding") continue;
      if (k === "set-cookie") (headers[k] ??= []).push(v);
      else headers[k] = headers[k] === undefined ? v : `${headers[k]}, ${v}`;
    }
    const rest = head.subarray(nl + 1);
    try {
      res.writeHead(meta.status, line(meta.statusText || ""), headers);
    } catch {
      // A status text or header Node won't send as is: the status alone, and the headers it takes.
      for (const k of Object.keys(headers)) try { res.setHeader(k, headers[k]); } catch { delete headers[k]; }
      res.writeHead(meta.status);
    }
    if (req.method === "HEAD" || meta.status === 204 || meta.status === 304) { stop(); return res.end(); }
    if (rest.length) res.write(rest);
    child.stdout.pipe(res);
  };
  child.stdout.on("data", onData);
  child.stdout.on("end", () => { if (!answered) { answered = true; fail(res, 502, "The page didn't answer."); } });
}

/** Plain HTTP straight to the server, on the guest's own sockets (direct mode). Resolves false when it could not connect. */
function direct(req, res, url, body) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const up = http.request({ host: u.hostname, port: u.port || 80, method: req.method, path: u.pathname + u.search, headers: [["host", u.host], ...headerPairs(req)].flat(), timeout: CONNECT_MS, agent: false });
    let connected = false;
    up.on("socket", (s) => s.once("connect", () => { connected = true; }));
    up.on("timeout", () => up.destroy(new Error("timeout")));
    up.on("error", () => { if (!connected) resolve(false); else { res.destroy(); resolve(true); } });
    up.on("response", (r) => {
      res.writeHead(r.statusCode, r.statusMessage, Object.fromEntries(Object.entries(r.headers).filter(([k]) => !HOP.has(k))));
      r.pipe(res);
      resolve(true);
    });
    res.on("close", () => up.destroy());
    up.end(body ?? undefined);
  });
}

async function forward(req, res, url) {
  let body;
  try { body = await readBody(req); } catch (e) { return fail(res, e.status ?? 400, e.message); }
  if (url.startsWith("http:") && currentMode() === "direct" && (await direct(req, res, url, body))) return;
  viaPage(req, res, url, body);
}

/** HTTPS opened here: requests inside the tunnel go to the page as https://host[:port]/path. */
const inner = http.createServer((req, res) => {
  const target = req.socket.noveoTarget;
  if (!target) return fail(res, 400, "No target.");
  forward(req, res, `https://${target}${req.url.startsWith("/") ? req.url : "/" + req.url}`);
});
inner.on("upgrade", (req, socket) => socket.end("HTTP/1.1 501 Not Implemented\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\nWebSockets need Noveo Relay.\n"));
inner.on("clientError", (_e, socket) => socket.destroy());

function intercept(client, host, port, head) {
  client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
  if (head?.length) client.unshift(head);
  const authority = port === 443 ? host : `${host.includes(":") ? `[${host}]` : host}:${port}`;
  contextFor(host).then((secureContext) => {
    const socket = new tls.TLSSocket(client, {
      isServer: true,
      secureContext,
      ALPNProtocols: ["http/1.1"],
      // The client may name another host in its SNI than it gave CONNECT: serve that one.
      SNICallback: (name, cb) => contextFor(name || host).then((c) => cb(null, c), (e) => cb(e)),
    });
    socket.noveoTarget = authority;
    socket.on("error", () => socket.destroy());
    inner.emit("connection", socket);
  }, () => client.destroy());
}

function tunnel(client, host, port, head) {
  return new Promise((resolve) => {
    const up = net.connect({ host, port, timeout: CONNECT_MS });
    up.once("timeout", () => up.destroy(new Error("timeout")));
    up.once("error", () => resolve(false));
    up.once("connect", () => {
      up.setTimeout(0);
      up.removeAllListeners("error");
      up.on("error", () => client.destroy());
      client.on("error", () => up.destroy());
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head?.length) up.write(head);
      up.pipe(client);
      client.pipe(up);
      resolve(true);
    });
  });
}

const server = http.createServer((req, res) => {
  if (!/^https?:\/\//i.test(req.url)) return fail(res, 400, "This is the guest's network proxy.");
  forward(req, res, req.url);
});
server.on("connect", async (req, client, head) => {
  client.on("error", () => client.destroy());
  const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url);
  if (!m) return client.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  const [, host, p] = m, port = Number(p);
  if (currentMode() === "direct" && (await tunnel(client, host, port, head))) return;
  intercept(client, host, port, head);
});
server.on("clientError", (_e, socket) => socket.destroy());
server.keepAliveTimeout = 30_000;
// One bad request must not take the network away from every program: say so and go on.
process.on("uncaughtException", (e) => console.error(`noveo-net: ${e?.message ?? e}`));

server.on("error", (e) => { console.error(`noveo-net: ${e.message}`); process.exit(1); });
mkdirSync(RUN, { recursive: true });
server.listen(PORT, "127.0.0.1", async () => {
  // Only the proxy that got the port makes the CA: one that lost it must not replace the other's.
  try { leaf = leafMaker(await loadOrCreateCa(DIR)); } catch (e) { console.error(`noveo-net: ${e.message}`); process.exit(1); }
  writeFileSync(join(RUN, "proxy.pid"), String(process.pid));
  console.log(`noveo-net: listening on 127.0.0.1:${PORT}`);
});
