// Pyodide's worker (python.worker.ts): started on first use, kept warm between runs, and
// killed when a run passes its timeout or is cancelled, since a busy Python loop can't be
// interrupted from outside. The next run starts a fresh one.
import { transfer, wrap, type Remote } from "comlink";
import type { PyRequest, PyResult } from "./pythonWork";
import { owned } from "./lazyWorker";

type Api = { runPython(req: PyRequest): Promise<PyResult> };
const IDLE_MS = 3 * 60_000;
let worker: { w: Worker; api: Remote<Api> } | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;

function kill() {
  clearTimeout(idle);
  worker?.w.terminate();
  worker = null;
}

export class PythonStopped extends Error {}

// One run at a time: the worker has one Python and one copy of the files.
let queue: Promise<unknown> = Promise.resolve();

/** Runs `req` (its files' bytes move to the worker); throws PythonStopped on timeout or abort. */
export function runPython(req: PyRequest, timeoutMs: number, signal?: AbortSignal): Promise<PyResult> {
  const run = queue.then(() => runNow(req, timeoutMs, signal));
  queue = run.catch(() => {});
  return run;
}

async function runNow(req: PyRequest, timeoutMs: number, signal?: AbortSignal): Promise<PyResult> {
  if (signal?.aborted) throw new PythonStopped("Cancelled.");
  clearTimeout(idle);
  if (!worker) {
    const w = new Worker(new URL("./python.worker.ts", import.meta.url), { type: "module", name: "noveo-python" });
    worker = { w, api: wrap<Api>(w) };
  }
  const files = req.files.map((f) => ({ ...f, bytes: owned(f.bytes) }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stop = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PythonStopped(`Stopped after ${Math.round(timeoutMs / 1000)} s.`)), timeoutMs);
    onAbort = () => reject(new PythonStopped("Cancelled."));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([worker.api.runPython(transfer({ ...req, files }, files.map((f) => f.bytes.buffer as ArrayBuffer))), stop]);
  } catch (e) {
    if (e instanceof PythonStopped) kill();
    throw e;
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (worker) idle = setTimeout(kill, IDLE_MS);
  }
}
