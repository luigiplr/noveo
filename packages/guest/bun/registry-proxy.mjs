// The npm registry for bun on Noveo's Linux, at http://127.0.0.1:4873, while the tab's network
// (src/guestNet.ts) is not up: the bun wrapper points BUN_CONFIG_REGISTRY here then.
// The tab reaches only http://registry.npmjs.org (the page answers it with its own fetch: see
// NET_ROUTES in src/linux.ts). Bun resolves through any registry, but downloads each package
// from the https address the registry names, which the tab can't reach. This passes requests
// on to the registry over http and points those addresses back here, so the downloads come
// through too. JSR's npm layer is here as well, under /~jsr/ (~/.bunfig.toml maps the @jsr scope
// to it: `bun add @jsr/std__path`). The bun wrapper (~/.local/bin/bun) starts it; it leaves after
// 10 idle minutes.
import http from "node:http";
import { rmSync, writeFileSync } from "node:fs";

const PORT = 4873;
const HERE = `http://127.0.0.1:${PORT}/`;
/** Where a path goes: the first prefix that matches (each upstream is one the tab can reach: NET_ROUTES). */
const UPSTREAMS = [
  { prefix: "/~jsr/", host: "npm.jsr.io" },
  { prefix: "/", host: "registry.npmjs.org" },
];
/** Each upstream's own addresses in its metadata, pointed back here. */
const rewrite = (text) => UPSTREAMS.reduce((t, u) => {
  const here = HERE + u.prefix.slice(1);
  return t.replaceAll(`https://${u.host}/`, here).replaceAll(`http://${u.host}/`, here);
}, text);
const PID = "/tmp/noveo-registry.pid";
const IDLE_MS = 10 * 60_000;

let last = Date.now();
const server = http.createServer((req, res) => {
  last = Date.now();
  const u = UPSTREAMS.find((x) => (req.url ?? "/").startsWith(x.prefix));
  const path = "/" + (req.url ?? "/").slice(u.prefix.length);
  const headers = { ...req.headers, host: u.host, "accept-encoding": "identity" };
  const up = http.request({ host: u.host, port: 80, path, method: req.method, headers }, (r) => {
    last = Date.now();
    const out = { ...r.headers };
    // Metadata: the package's download addresses, pointed here. Downloads stream through as they are.
    if (String(r.headers["content-type"] ?? "").includes("json")) {
      const parts = [];
      r.on("data", (c) => parts.push(c));
      r.on("end", () => {
        const body = Buffer.from(rewrite(Buffer.concat(parts).toString("utf8")));
        delete out["content-encoding"];
        delete out["transfer-encoding"];
        out["content-length"] = String(body.length);
        res.writeHead(r.statusCode ?? 502, out);
        res.end(body);
      });
      r.on("error", () => res.destroy());
    } else {
      res.writeHead(r.statusCode ?? 502, out);
      r.pipe(res);
    }
  });
  up.on("error", (e) => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end(`registry unreachable: ${e.message}\n`);
  });
  req.pipe(up);
});

const stop = () => { rmSync(PID, { force: true }); process.exit(0); };
server.on("error", (e) => { console.error(e.message); process.exit(e.code === "EADDRINUSE" ? 0 : 1); });
server.listen(PORT, "127.0.0.1", () => writeFileSync(PID, String(process.pid)));
setInterval(() => { if (Date.now() - last > IDLE_MS) stop(); }, 30_000).unref();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
