// Serves Chrome DevTools for the preview (src/ui/devtools.ts) under /devtools/, straight from
// the pinned packages: chii's build of the Chrome devtools-frontend (BSD-3-Clause, about
// 14 MB in 640 files, fetched only as the panels need them) and chobitsu's browser bundle (MIT).
// In dev a middleware serves them with the page's isolation headers; a build emits them.
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import type { Plugin } from "vite";

const require = createRequire(import.meta.url);
/** A package's folder. Some (chobitsu) don't export package.json, so fall back to the entry file's package root. */
const pkgDir = (name: string) => {
  try { return dirname(require.resolve(`${name}/package.json`)); } catch {}
  try {
    const entry = require.resolve(name);
    const at = entry.lastIndexOf(`/node_modules/${name}/`);
    return at >= 0 ? entry.slice(0, at + `/node_modules/${name}`.length) : null;
  } catch { return null; }
};

/** Published path under /devtools/ -> file on disk. */
function sources(): { frontEnd: string | null; chobitsu: string | null } {
  const chii = pkgDir("chii"), chobitsu = pkgDir("chobitsu");
  const fe = chii && join(chii, "public", "front_end");
  const cb = chobitsu && join(chobitsu, "dist", "chobitsu.js");
  return { frontEnd: fe && existsSync(fe) ? fe : null, chobitsu: cb && existsSync(cb) ? cb : null };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".avif": "image/avif", ".woff2": "font/woff2", ".map": "application/json",
};

function* walk(dir: string, base = dir): Generator<string> {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* walk(p, base);
    else yield p.slice(base.length + 1);
  }
}

export function devtools(isolation: Record<string, string>): Plugin {
  const src = sources();
  const file = (path: string): string | null => {
    if (path === "/devtools/chobitsu.js") return src.chobitsu;
    if (!path.startsWith("/devtools/front_end/") || !src.frontEnd) return null;
    const rel = normalize(decodeURIComponent(path.slice("/devtools/front_end/".length)));
    if (rel.startsWith("..")) return null;
    const p = join(src.frontEnd, rel);
    return existsSync(p) && statSync(p).isFile() ? p : null;
  };
  return {
    name: "factory-devtools",
    configureServer(server) {
      if (!src.frontEnd || !src.chobitsu) server.config.logger.warn("[devtools] chii or chobitsu is not installed: the preview's DevTools are off");
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split(/[?#]/)[0];
        if (!path.startsWith("/devtools/")) return next();
        const p = file(path);
        if (!p) { res.statusCode = 404; for (const [k, v] of Object.entries(isolation)) res.setHeader(k, v); return res.end("not found"); }
        res.setHeader("content-type", TYPES[extname(p)] ?? "application/octet-stream");
        res.setHeader("cache-control", "public, max-age=3600");
        res.setHeader("cross-origin-resource-policy", "same-origin");
        for (const [k, v] of Object.entries(isolation)) res.setHeader(k, v);
        res.end(readFileSync(p));
      });
    },
    generateBundle() {
      if (this.environment?.name !== "client") return;
      if (src.chobitsu) this.emitFile({ type: "asset", fileName: "devtools/chobitsu.js", source: readFileSync(src.chobitsu) });
      if (src.frontEnd) for (const rel of walk(src.frontEnd)) {
        this.emitFile({ type: "asset", fileName: `devtools/front_end/${rel}`, source: readFileSync(join(src.frontEnd, rel)) });
      }
    },
  };
}
