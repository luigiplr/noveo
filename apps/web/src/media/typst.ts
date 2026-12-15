// The Typst compiler's worker (typst.worker.ts), started on first use. The compiler's Wasm is
// over Workers Static Assets' 25 MiB, so a build serves it from the asset host
// (vite-large-asset.ts); it's imported here because the plugin doesn't run in a worker's bundle.
import compilerWasm from "@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?large";
import { transfer } from "comlink";
import type { PdfRequest, PdfResult } from "./typstWork";
import { lazyWorker, owned } from "./lazyWorker";

const withWorker = lazyWorker<{ makePdf(req: PdfRequest): Promise<PdfResult> }>(
  () => new Worker(new URL("./typst.worker.ts", import.meta.url), { type: "module", name: "noveo-typst" }),
);

/** Takes the files' and fonts' bytes (moved to the worker, not copied). */
export function makePdf(req: Omit<PdfRequest, "wasm">): Promise<PdfResult> {
  const files = req.files.map((f) => ({ ...f, bytes: owned(f.bytes) }));
  const fonts = req.fonts.map(owned);
  const buffers = [...files.map((f) => f.bytes.buffer), ...fonts.map((f) => f.buffer)] as ArrayBuffer[];
  return withWorker((api) => api.makePdf(transfer({ wasm: compilerWasm, main: req.main, files, fonts }, buffers)));
}
