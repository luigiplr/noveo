// Which of the app's files end up in the visitor's browser. Next.js ships a "use client" module
// and everything it imports, the Pages Router's pages (not pages/api), and public/ as is.
// Nothing off the shelf answers this for a file listing in a tab (Next's own graph lives in its
// compiler), so it follows imports with a regex: good enough to place a secret, and it stops at
// `import "server-only"`, which makes Next refuse to bundle a module for the client.
import type { SourceText } from "./types";

const CODE = /\.(m?[jt]sx?|cjs)$/;
const CLIENT_DIRECTIVE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/;
// A "use server" module reaches the client as references to its actions, not as code.
const SERVER_ONLY = /\bimport\s+["']server-only["']|^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/;
const IMPORT = /(?:\bimport|\bexport)\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?["']([^"'\n]+)["']|\bimport\(\s*["']([^"'\n]+)["']\s*\)|\brequire\(\s*["']([^"'\n]+)["']\s*\)/g;
const EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

export const isPublicAsset = (path: string) => path.startsWith("public/");
export const isClientEntry = (f: SourceText) =>
  CODE.test(f.path) && (CLIENT_DIRECTIVE.test(f.text) || (/^(src\/)?pages\//.test(f.path) && !/^(src\/)?pages\/api\//.test(f.path)));

/** The aliases in tsconfig/jsconfig `paths` ("@/*": ["./src/*"]), as prefix to directory. */
export function aliases(config: string | undefined): [string, string][] {
  const fallback: [string, string][] = [["@/", ""], ["@/", "src/"], ["~/", ""], ["~/", "src/"]];
  if (!config) return fallback;
  try {
    // tsconfig allows comments and trailing commas.
    const json = JSON.parse(config.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? "").replace(/,(\s*[}\]])/g, "$1"));
    const base = String(json?.compilerOptions?.baseUrl ?? ".").replace(/^\.\/?/, "").replace(/\/?$/, "/").replace(/^\/$/, "");
    const out: [string, string][] = [];
    for (const [k, v] of Object.entries((json?.compilerOptions?.paths ?? {}) as Record<string, string[]>)) {
      if (!k.endsWith("/*")) continue;
      for (const to of v) if (to.endsWith("/*")) out.push([k.slice(0, -1), normal(base + to.slice(0, -1).replace(/^\.\//, ""))]);
    }
    return out.length ? out : fallback;
  } catch {
    return fallback;
  }
}

function normal(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/") + (path.endsWith("/") && out.length ? "/" : "");
}

function resolve(from: string, spec: string, known: Set<string>, alias: [string, string][]): string | null {
  const bases: string[] = [];
  if (spec.startsWith(".")) bases.push(normal(from.replace(/[^/]*$/, "") + spec));
  else for (const [prefix, dir] of alias) if (spec.startsWith(prefix)) bases.push(normal(dir + spec.slice(prefix.length)));
  for (const b of bases) for (const e of EXTS) if (known.has(b + e)) return b + e;
  return null;
}

/** Each browser-bound code file, with the client entry that pulls it in (itself for an entry). */
export function clientFiles(files: SourceText[], tsconfig?: string): Map<string, string> {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const known = new Set(byPath.keys());
  const alias = aliases(tsconfig);
  const out = new Map<string, string>();
  const queue: string[] = [];
  for (const f of files) if (isClientEntry(f)) { out.set(f.path, f.path); queue.push(f.path); }
  while (queue.length) {
    const path = queue.shift()!;
    const text = byPath.get(path)?.text ?? "";
    for (const m of text.matchAll(IMPORT)) {
      if (/^import\s+type\s/.test(m[0])) continue; // erased at build
      const spec = m[1] ?? m[2] ?? m[3];
      const to = spec && resolve(path, spec, known, alias);
      if (!to || out.has(to) || !CODE.test(to)) continue;
      if (SERVER_ONLY.test(byPath.get(to)?.text ?? "")) continue;
      out.set(to, out.get(path)!);
      queue.push(to);
    }
  }
  return out;
}
