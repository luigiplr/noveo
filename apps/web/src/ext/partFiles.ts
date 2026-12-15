// Which of a package's files belong to its parts, so install keeps exactly those (verified, in
// IndexedDB beside the extension bundles: ./store.ts) and nothing is fetched again later. A
// prompt or theme is one file; a skill or template is a folder, kept whole except for
// dependencies and build output a template's author may have left in it. An extension is its
// bundle plus the WebAssembly beside it (in its folder or below), which the bundle loads with
// noveoHost.wasm() (./host.ts).
//
// Pure: runs under `node --test`, in the tab and in the hub's indexer.
import type { PartKind } from "./manifest";
import type { Parts } from "./parts";

/** Folders never kept from a part: dependencies and build output the guest makes itself. */
const SKIP_DIRS = new Set(["node_modules", ".next", ".turbo", ".vercel", ".git", ".pnpm-store"]);
const SKIP_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

const FOLDER_KINDS: PartKind[] = ["skills", "templates"];
const FILE_KINDS: PartKind[] = ["extensions", "prompts", "themes"];

/** An extension's own files besides its bundle: WebAssembly modules. */
const isAsset = (path: string) => path.endsWith(".wasm");
const dirOf = (path: string) => path.split("/").slice(0, -1).join("/");
const under = (dir: string, path: string) => (dir ? path.startsWith(`${dir}/`) : true);

/** The WebAssembly an extension entry ships: files in its folder or below, by path inside the package. */
export function extensionAssetPaths(entry: string, files: Iterable<string>): string[] {
  const dir = dirOf(entry);
  return [...files].filter((f) => isAsset(f) && under(dir, f) && keepInPart(dir ? f.slice(dir.length + 1) : f)).sort();
}

/** An entry's assets, by path relative to the entry's folder (what noveoHost.file() takes). */
export function extensionAssets(entry: string, all: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const dir = dirOf(entry);
  return Object.fromEntries(extensionAssetPaths(entry, Object.keys(all)).map((p) => [dir ? p.slice(dir.length + 1) : p, all[p]!]));
}

/** Whether a path inside a part's folder is worth keeping. */
function keepInPart(rel: string): boolean {
  const segs = rel.split("/");
  return !segs.slice(0, -1).some((s) => SKIP_DIRS.has(s)) && !SKIP_FILES.has(segs.at(-1)!);
}

/** Every file the parts are made of, from the package's file list (sorted, no duplicates). */
export function partFilePaths(parts: Parts, files: Iterable<string>): string[] {
  const out = new Set<string>();
  const list = [...files];
  for (const k of FILE_KINDS) for (const p of parts[k]) out.add(p);
  for (const e of parts.extensions) for (const a of extensionAssetPaths(e, list)) out.add(a);
  const folders = FOLDER_KINDS.flatMap((k) => parts[k]);
  if (folders.length) {
    for (const f of list) {
      const dir = folders.find((d) => f.startsWith(`${d}/`));
      if (dir && keepInPart(f.slice(dir.length + 1))) out.add(f);
    }
  }
  return [...out].sort();
}

/** The files of the parts that are on, out of everything kept for the package. */
export function filesInParts(parts: Parts, all: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const p of partFilePaths(parts, Object.keys(all))) if (all[p]) out[p] = all[p];
  return out;
}

/** A folder's files, by path inside it. */
export function filesUnder(all: Record<string, Uint8Array>, folder: string): Record<string, Uint8Array> {
  const prefix = `${folder}/`;
  const out: Record<string, Uint8Array> = {};
  for (const [p, bytes] of Object.entries(all)) if (p.startsWith(prefix) && keepInPart(p.slice(prefix.length))) out[p.slice(prefix.length)] = bytes;
  return out;
}

const decoder = new TextDecoder("utf-8", { fatal: true });
/** A file as UTF-8 text, or null when it isn't text. */
export function textOf(bytes: Uint8Array | undefined): string | null {
  if (!bytes) return null;
  try { return decoder.decode(bytes); } catch { return null; }
}

/** A name as a slug: lowercase letters, digits and single hyphens. */
export const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
