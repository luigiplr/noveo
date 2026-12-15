// The image encoder's worker (image.worker.ts), started on first use.
import { transfer } from "comlink";
import type { OptimizeRequest, OptimizeResult } from "./imageWork";
import { lazyWorker, owned } from "./lazyWorker";

const withWorker = lazyWorker<{ optimizeImage(bytes: Uint8Array, req: OptimizeRequest): Promise<OptimizeResult> }>(
  () => new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module", name: "noveo-images" }),
);

/** Takes the bytes (moved to the worker, not copied). */
export function optimizeImage(bytes: Uint8Array, req: OptimizeRequest): Promise<OptimizeResult> {
  const own = owned(bytes);
  return withWorker((api) => api.optimizeImage(transfer(own, [own.buffer as ArrayBuffer]), req));
}
