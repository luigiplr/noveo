// The image encoder's worker (image.worker.ts), started on first use and stopped after a
// minute idle, so its codecs don't hold memory between runs.
import { transfer, wrap, type Remote } from "comlink";
import type { OptimizeRequest, OptimizeResult } from "./imageWork";

type Api = { optimizeImage(bytes: Uint8Array, req: OptimizeRequest): Promise<OptimizeResult> };
const IDLE_MS = 60_000;
let worker: { w: Worker; api: Remote<Api> } | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let busy = 0;

function start() {
  clearTimeout(idle);
  if (!worker) {
    const w = new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module", name: "noveo-images" });
    worker = { w, api: wrap<Api>(w) };
  }
  return worker.api;
}

function release() {
  if (--busy > 0) return;
  idle = setTimeout(() => {
    worker?.w.terminate();
    worker = null;
  }, IDLE_MS);
}

/** Takes the bytes (moved to the worker, not copied). */
export async function optimizeImage(bytes: Uint8Array, req: OptimizeRequest): Promise<OptimizeResult> {
  const api = start();
  busy++;
  try {
    const own = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
    return await api.optimizeImage(transfer(own, [own.buffer as ArrayBuffer]), req);
  } finally {
    release();
  }
}
