// The npm registry for bun on Noveo's Linux, at http://127.0.0.1:4873 (~/.bunfig.toml).
// The tab reaches only http://registry.npmjs.org (the page answers it with its own fetch: see
// NET_ROUTES in src/linux.ts). Bun resolves through any registry, but downloads each package
// from the https address the registry names, which the tab can't reach. This passes requests
// on to the registry over http and points those addresses back here, so the downloads come
// through too. The bun wrapper (~/.local/bin/bun) starts it; it leaves after 10 idle minutes.
import http from "node:http";
import { rmSync, writeFileSync } from "node:fs";

const UPSTREAM = "registry.npmjs.org";
const PORT = 4873;
const HERE = `http://127.0.0.1:${PORT}/`;
const PID = "/tmp/noveo-registry.pid";
const IDLE_MS = 10 * 60_000;

let last = Date.now();
const server = http.createServer((req, res) => {
  last = Date.now();
  const headers = { ...req.headers, host: UPSTREAM, "accept-encoding": "identity" };
  const up = http.request({ host: UPSTREAM, port: 80, path: req.url, method: req.method, headers }, (r) => {
    last = Date.now();
    const out = { ...r.headers };
    // Metadata: the package's download addresses, pointed here. Downloads stream through as they are.
    if (String(r.headers["content-type"] ?? "").includes("json")) {
      const parts = [];
      r.on("data", (c) => parts.push(c));
      r.on("end", () => {
        const body = Buffer.from(Buffer.concat(parts).toString("utf8").replaceAll(`https://${UPSTREAM}/`, HERE).replaceAll(`http://${UPSTREAM}/`, HERE));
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
