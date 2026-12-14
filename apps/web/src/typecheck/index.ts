// The typecheck in the page (src/typecheck/worker.ts runs tsrs as WebAssembly), fed from Linux:
// the project's sources and its dependencies' type declarations, read in batched tars and kept
// here by size and time, so each check after the first moves only what changed.
//
// Why: Linux's CPU is emulated, so even a native compiler there runs several times slower than
// WebAssembly in the page. If this can't run (no tsconfig.json, too much to hold, tsrs fails), the
// caller falls back to TypeScript 7 in Linux (src/diagnostics.ts).
import { APP_DIR, guestExec } from "@/linux";
import type { FromWorker, ToWorker } from "./worker";

const dec = new TextDecoder();
const ROOT = "/app";
/** More than this in sources and types and the check stays in Linux. */
const MAX_BYTES = 160 * 2 ** 20;
const BATCH = 400;

const SKIP = ["./.git", "./.next", "./.svelte-kit", "./.nuxt", "./.output", "./.astro", "./.expo", "./.react-router", "./dist", "./build", "./node_modules/.cache", "./node_modules/.vite"];
const SOURCE = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "json", "svelte", "vue"].map((e) => `-name '*.${e}'`).join(" -o ");
const TYPES = ["d.ts", "d.mts", "d.cts"].map((e) => `-name '*.${e}'`).join(" -o ") + " -o -name package.json";
// One find: the project's own sources, and only declarations and package.json in node_modules.
const SCAN = `cd ${APP_DIR} && [ -f tsconfig.json ] || exit 99; find . \\( ${SKIP.map((p) => `-path ${p}`).join(" -o ")} \\) -prune -o -type f \\( \\( -path './node_modules/*' \\( ${TYPES} \\) \\) -o \\( ! -path './node_modules/*' \\( ${SOURCE} \\) \\) \\) -exec stat -c '%s|%Y|%n' {} + 2>/dev/null`;

let worker: Worker | null = null;
/** path → "size|mtime" as the worker holds it. */
let held = new Map<string, string>();
let seq = 0;
const waiting = new Map<number, (r: FromWorker) => void>();

function theWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "typecheck" });
  worker.addEventListener("message", (e: MessageEvent<FromWorker>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); });
  // A crashed worker (out of memory) starts over next time, empty.
  worker.addEventListener("error", () => { worker?.terminate(); worker = null; held = new Map(); for (const w of waiting.values()) w({ type: "error", id: -1, error: "the typecheck worker stopped" }); waiting.clear(); });
  return worker;
}
const post = (m: ToWorker, transfer: Transferable[] = []) => theWorker().postMessage(m, transfer);

async function sh(script: string, input?: Uint8Array) {
  const r = await guestExec("sh", ["-c", script], { input, timeoutMs: 300_000 });
  return { code: r.exitCode, out: r.stdout, err: dec.decode(r.stderr) };
}

async function read(paths: string[]): Promise<[string, Uint8Array][]> {
  const { unpackTar } = await import("modern-tar");
  const out: [string, Uint8Array][] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const list = paths.slice(i, i + BATCH).map((p) => `./${p}`).join("\n") + "\n";
    const r = await sh(`cd ${APP_DIR} && tar cf - -T -`, new TextEncoder().encode(list));
    for (const e of await unpackTar(r.out)) if (e.header.type === "file" && e.data) out.push([`${ROOT}/${e.header.name.replace(/^\.\//, "")}`, e.data]);
  }
  return out;
}

/** Forgets what the worker holds (another project opened). */
export function resetTypecheck() {
  held = new Map();
  if (worker) post({ type: "update", reset: true, write: [], remove: [] });
}

/**
 * Typechecks the open project in the page. Returns tsc's text output (`--pretty false`), or
 * null when the page can't do it here (no tsconfig.json, too big, or tsrs failed): then the
 * caller runs TypeScript in Linux instead.
 */
export async function typecheckInPage(): Promise<{ output: string } | null> {
  const scan = await sh(SCAN);
  if (scan.code === 99) return null;
  const now = new Map<string, string>();
  let bytes = 0;
  for (const line of dec.decode(scan.out).split("\n")) {
    const a = line.indexOf("|"), b = line.indexOf("|", a + 1);
    if (a < 0 || b < 0) continue;
    bytes += Number(line.slice(0, a)) || 0;
    now.set(line.slice(b + 1).replace(/^\.\//, ""), line.slice(0, b));
  }
  if (bytes > MAX_BYTES) return null;
  const changed = [...now].filter(([p, v]) => held.get(p) !== v).map(([p]) => p);
  const removed = [...held.keys()].filter((p) => !now.has(p)).map((p) => `${ROOT}/${p}`);
  if (changed.length || removed.length) {
    const write = await read(changed);
    // Each buffer once: a tar reader may slice several files out of one.
    const buffers = [...new Set(write.map(([, d]) => d.buffer as ArrayBuffer))];
    post({ type: "update", write, remove: removed }, buffers);
    held = now;
  }
  const id = ++seq;
  const r = await new Promise<FromWorker>((resolve) => {
    waiting.set(id, resolve);
    post({ type: "check", id, cwd: ROOT, args: ["-p", `${ROOT}/tsconfig.json`, "--noEmit", "--pretty", "false"] });
  });
  // A panic or trap in the compiler (exit 5) isn't the project's fault: let Linux check it.
  if (r.type === "error" || r.exitCode === 5) return null;
  return { output: r.output.replaceAll(`${ROOT}/`, "") };
}
