// code_outline: a file's or a folder's declarations with line numbers, so the agent finds its way
// around a project without reading whole files. tree-sitter parses in the page (./outline/parse.ts,
// loaded on the first call); ./outline/symbols.ts reads each tree. A folder gives a repo map, the
// top-level declarations of its code files, capped so it stays a few thousand tokens.
import { listFiles, readFile } from "@/linux";
import { langOf, matching, symbolLines, type FileOutline } from "./outline/symbols";
import type { HostTool } from "./types";

/** A folder's map stops at about this many characters (~2.5k tokens). */
const MAP_BUDGET = 10_000;
/** One file's outline stops here. */
const FILE_BUDGET = 16_000;
const PER_FILE = 30;
/** Bigger files are bundles or generated, not code to find one's way in. */
const MAX_BYTES = 512_000;
/** Not worth a folder map's room: static files, minified code and data (JSON outlines as a file). */
const MAP_SKIP = /(^|\/)public\/|\.min\.[cm]?[jt]sx?$|\.min\.css$|\.json$/;

const outline = async (path: string, text: string): Promise<FileOutline | null> => {
  const lang = langOf(path);
  if (!lang || text.length > MAX_BYTES) return null;
  return (await import("./outline/parse")).outlineOf(lang, text);
};

/** Lines up to a character budget, and a last line saying how many were left out. */
function capped(lines: string[], budget: number, more: (n: number) => string) {
  let used = 0;
  for (let i = 0; i < lines.length; i++) {
    used += lines[i]!.length + 1;
    if (used > budget) return [...lines.slice(0, i), more(lines.length - i)];
  }
  return lines;
}

async function fileOutline(path: string, name?: string): Promise<string> {
  const text = await readFile(path);
  if (text === null) return `${path} does not exist.`;
  if (!langOf(path)) return `No outline for ${path}: read it instead. Outlines cover TS/JS, CSS, PHP, Python and JSON.`;
  const o = await outline(path, text);
  if (!o) return `${path} is too big to outline (${Math.round(text.length / 1000)} kB); search it with search_code.`;
  const symbols = name ? matching(o, name) : o.symbols;
  if (!symbols.length) return name ? `Nothing named like ${JSON.stringify(name)} in ${path}.` : `${path}: no declarations (${text.split("\n").length} lines).`;
  const head = [`${path} (${text.split("\n").length} lines)`];
  if (o.imports.length && !name) head.push(`imports: ${[...new Set(o.imports)].join(", ")}`.slice(0, 400));
  return [...head, ...capped(symbolLines(symbols), FILE_BUDGET, (n) => `… ${n} more; pass name to find one.`)].join("\n");
}

async function folderMap(dir: string, files: string[], name: string | undefined, signal?: AbortSignal): Promise<string> {
  const code = files.filter((f) => (!dir || f.startsWith(`${dir}/`)) && langOf(f) && !MAP_SKIP.test(f));
  if (!code.length) return `No code files in ${dir || "the app"}.`;
  const out: string[] = [];
  let used = 0;
  let shown = 0;
  // A few files read at a time (each read is a guest command), in path order, until the map is full.
  for (let i = 0; i < code.length && used < MAP_BUDGET; i += 8) {
    if (signal?.aborted) throw new Error("cancelled");
    const batch = code.slice(i, i + 8);
    const outlines = await Promise.all(batch.map(async (f) => { const t = await readFile(f); return t === null ? null : outline(f, t); }));
    for (const [j, o] of outlines.entries()) {
      shown = i + j + 1;
      if (!o) continue;
      const symbols = name ? matching(o, name) : o.symbols.filter((s) => s.depth === 0);
      if (name && !symbols.length) continue;
      const lines = [batch[j]!, ...symbolLines(symbols.slice(0, PER_FILE), "  ")];
      if (symbols.length > PER_FILE) lines.push(`  … ${symbols.length - PER_FILE} more`);
      out.push(...lines);
      used += lines.reduce((n, l) => n + l.length + 1, 0);
      if (used >= MAP_BUDGET) break;
    }
  }
  if (!out.length) return name ? `Nothing named like ${JSON.stringify(name)} in ${dir || "the app"}.` : `No declarations in ${dir || "the app"}'s code.`;
  if (shown < code.length) out.push(`… ${code.length - shown} more files; outline a subfolder or pass name.`);
  return out.join("\n");
}

export const codeOutlineTool: HostTool = {
  name: "code_outline",
  description:
    "Outlines code with line numbers: exports, functions, components, classes and their methods, types (TS/JS, CSS, PHP, Python, JSON). For a folder (default: the whole app), a map of each file's top-level declarations. name keeps only declarations whose name contains it: where is X defined. Use it to find your way before reading files.",
  idempotent: true,
  writes: false,
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "A file or folder, relative to the app. Default: the app." },
      name: { type: "string" },
    },
  },
  async execute(input, { signal }) {
    const a = input as { path?: string; name?: string };
    const path = (a.path ?? "").replace(/^\.?\/+/, "").replace(/\/+$/, "").replace(/^\.$/, "");
    if (path.split("/").includes("..")) throw new Error("path stays inside the app");
    const name = a.name?.trim() || undefined;
    const files = await listFiles();
    // Not one of the app's own files (node_modules' type declarations, say) but a file all the same.
    const isFile = files.includes(path) || (Boolean(path) && Boolean(langOf(path)) && !files.some((f) => f.startsWith(`${path}/`)));
    return isFile ? fileOutline(path, name) : folderMap(path, files, name, signal);
  },
};
