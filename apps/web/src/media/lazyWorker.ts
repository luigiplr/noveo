// A comlink worker started on first use and stopped after a minute idle, so a tool's Wasm
// (image codecs, Typst) holds no memory between runs.
import { wrap, type Remote } from "comlink";

export function lazyWorker<Api>(make: () => Worker, idleMs = 60_000) {
  let worker: { w: Worker; api: Remote<Api> } | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let busy = 0;
  return async function withWorker<T>(f: (api: Remote<Api>) => Promise<T>): Promise<T> {
    clearTimeout(idle);
    if (!worker) {
      const w = make();
      worker = { w, api: wrap<Api>(w) };
    }
    busy++;
    try {
      return await f(worker.api);
    } finally {
      if (--busy === 0) {
        idle = setTimeout(() => {
          worker?.w.terminate();
          worker = null;
        }, idleMs);
      }
    }
  };
}

/** `bytes` ready to move to a worker: its own whole buffer, copied only when it shares one. */
export const owned = (bytes: Uint8Array) => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice());
