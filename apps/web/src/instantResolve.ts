// How the instant lane finds modules, for either of its bundlers (src/instant.ts: esbuild,
// src/instantRolldown.ts: Rolldown). Files come from the pod through a Source, never a disk, so
// Node's resolution is redone here over `read`: relative and `@/` paths, extensions and index
// files, and node_modules walked up from the importer with package.json `exports`.
// No runtime imports, so `node --test` loads it as is (scripts/instant-resolve.test.mjs).
import type { Source } from "./instant";

const pkgCache = new Map<string, string | null>(); // node_modules never changes under us
/** Every node_modules file the builds have read from the guest (null: looked for, missing). */
export const packagesRead = (): ReadonlyMap<string, string | null> => pkgCache;

// Source maps only once something reads them (the preview's element picker, src/ui/inspect.ts,
// maps React's JSX stacks back to the app's files): a build without one is a little faster.
let sourceMaps = false;
export const wantSourceMaps = () => { const was = sourceMaps; sourceMaps = true; return !was; };
export const sourceMapsWanted = () => sourceMaps;

const EXTS = ["", ".jsx", ".js", ".tsx", ".ts", ".mjs", ".cjs", ".json", ".css"];
const INDEX = ["/index.jsx", "/index.js", "/index.tsx", "/index.ts", "/index.mjs"];
const BUILTINS = new Set(["fs", "path", "os", "crypto", "stream", "util", "events", "buffer", "url", "http", "https", "zlib", "child_process", "net", "tls", "module", "worker_threads", "assert"]);

/** What a file is, in esbuild's loader names (a subset Rolldown's module types share, CSS aside). */
export type Loader = "jsx" | "js" | "ts" | "tsx" | "json" | "css" | "local-css" | "dataurl" | "text";
const LOADERS: Record<string, Loader> = { jsx: "jsx", js: "jsx", mjs: "js", cjs: "js", ts: "ts", tsx: "tsx", json: "json", css: "css", svg: "dataurl", png: "dataurl", jpg: "dataurl", jpeg: "dataurl", gif: "dataurl", webp: "dataurl", woff2: "dataurl", woff: "dataurl" };
export function loaderFor(path: string): Loader {
  if (path.endsWith(".module.css")) return "local-css";
  return LOADERS[path.slice(path.lastIndexOf(".") + 1)] ?? "text";
}

/** `next/*` imports get the small shims in src/instant.ts. */
export const isShim = (spec: string) => /^next(\/|$)/.test(spec);
/** A Node built-in ("fs", "node:path/posix") as its bare name, which bundles as an empty module; null otherwise. */
export function builtin(spec: string): string | null {
  const bare = spec.replace(/^node:/, "");
  return BUILTINS.has(bare.split("/")[0]!) ? bare : null;
}

export const dirname = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export function join(...parts: string[]) {
  const out: string[] = [];
  for (const seg of parts.join("/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out.join("/");
}

/** The file a package.json `exports` entry names, by the conditions a browser bundle wants. */
export function pickExport(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (Array.isArray(entry)) return pickExport(entry[0]);
  if (entry && typeof entry === "object") {
    const e = entry as Record<string, unknown>;
    for (const c of ["browser", "development", "import", "module", "default", "require"]) if (c in e) {
      const r = pickExport(e[c]);
      if (r) return r;
    }
  }
  return null;
}

/** One build's view of the pod: cached reads and Node-style resolution over them. */
export function podResolver(src: Source) {
  const read = async (p: string) => {
    if (!p.startsWith("node_modules/")) return src.read(p);
    if (src.cachePackages === false) return pkgCache.has(p) ? pkgCache.get(p)! : src.read(p);
    if (!pkgCache.has(p)) pkgCache.set(p, await src.read(p));
    return pkgCache.get(p)!;
  };
  const exists = async (p: string) => (await read(p)) !== null;
  async function resolveFile(p: string) {
    for (const e of EXTS) if (await exists(p + e)) return p + e;
    for (const i of INDEX) if (await exists(p + i)) return p + i;
    return null;
  }
  async function resolveBare(spec: string, importerDir: string) {
    const parts = spec.split("/");
    const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
    const sub = spec.slice(name.length + 1);
    // Walk up from the importer, as Node does, then fall back to the app's node_modules.
    const dirs: string[] = [];
    for (let d = importerDir; ; d = dirname(d)) {
      if (!d.endsWith("node_modules")) dirs.push(join(d, "node_modules", name));
      if (!d) break;
    }
    for (const pkgDir of dirs) {
      const raw = await read(`${pkgDir}/package.json`);
      if (raw === null) continue;
      const pkg = JSON.parse(raw);
      if (pkg.exports) {
        const exp = pkg.exports;
        const key = sub ? `./${sub}` : ".";
        const entry = typeof exp === "string" || Array.isArray(exp) || !Object.keys(exp).some((k) => k.startsWith(".")) ? (sub ? null : exp) : exp[key];
        const target = pickExport(entry);
        if (target) return resolveFile(join(pkgDir, target));
      }
      if (sub) return resolveFile(join(pkgDir, sub));
      const main = (typeof pkg.browser === "string" && pkg.browser) || pkg.module || pkg.main || "index.js";
      return resolveFile(join(pkgDir, main));
    }
    return null;
  }
  /** `spec` imported from a file in `dir` (both app-relative), as an app-relative path; null when missing. */
  async function resolve(spec: string, dir: string): Promise<string | null> {
    if (spec.startsWith("@/")) return resolveFile(join(spec.slice(2)));
    if (spec.startsWith(".") || spec.startsWith("/")) return resolveFile(join(spec.startsWith("/") ? "" : dir, spec));
    return resolveBare(spec, dir);
  }
  return { read, resolve };
}
