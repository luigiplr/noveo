/// <reference lib="webworker" />
// The project's typecheck, in a Worker of the page: tsrs (the TypeScript 7 compiler ported to
// Rust, as WebAssembly) over the project's files held in memory here. The page sends only the
// files that changed (src/typecheck/index.ts), so a check after an edit costs a compile, not a copy.
import { tsc } from "@tsrs/wasm";
import wasmUrl from "@tsrs/wasm/tsrs.wasm?url";

export type ToWorker =
  | { type: "update"; reset?: boolean; write: [string, Uint8Array][]; remove: string[] }
  | { type: "check"; id: number; args: string[]; cwd: string };
export type FromWorker = { type: "result"; id: number; exitCode: number; output: string } | { type: "error"; id: number; error: string };

const files = new Map<string, Uint8Array>();
let module: Promise<WebAssembly.Module> | null = null;

/** The compiler's module, compiled once per worker (it is 10 MB). */
function compiled() {
  // Streaming needs the server to say application/wasm; otherwise compile from the bytes.
  return (module ??= WebAssembly.compileStreaming(fetch(wasmUrl)).catch(async () => WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer())));
}

self.addEventListener("message", async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "update") {
    if (m.reset) files.clear();
    for (const p of m.remove) files.delete(p);
    for (const [p, data] of m.write) files.set(p, data);
    return;
  }
  try {
    const r = await tsc(m.args, { cwd: m.cwd, files: Object.fromEntries(files), module: await compiled() });
    const out: FromWorker = { type: "result", id: m.id, exitCode: r.exitCode, output: `${r.stdout ?? ""}${r.stderr ?? ""}` };
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(out);
  } catch (err) {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ type: "error", id: m.id, error: err instanceof Error ? err.message : String(err) } satisfies FromWorker);
  }
});
