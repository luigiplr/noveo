// webWork.ts's functions, run in a Web Worker started on first use (one for the tab), so the
// page stays smooth while a PDF is read or a repo packed. Where a worker can't start, the same
// functions run here instead.
import { transfer, wrap, type Remote } from "comlink";
import type * as Work from "./webWork";

type WorkApi = typeof Work;
let api: Promise<Remote<WorkApi> | WorkApi> | undefined;

function load(): Promise<Remote<WorkApi> | WorkApi> {
  return (api ??= (async () => {
    try {
      const w = new Worker(new URL("./web.worker.ts", import.meta.url), { type: "module", name: "noveo-web" });
      return wrap<WorkApi>(w);
    } catch {
      return import("./webWork");
    }
  })());
}

export const isPdf = (type: string, bytes: Uint8Array) =>
  /application\/(x-)?pdf/i.test(type) || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46); // %PDF

/** Moves `bytes` to the worker (no copy): the caller must not use them after. */
const owned = (bytes: Uint8Array) => (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice());

/** Takes the bytes (moved to the worker, not copied). */
export const pdfText = async (bytes: Uint8Array) => {
  const b = owned(bytes);
  return (await load()).pdfText(transfer(b, [b.buffer as ArrayBuffer]));
};

export const fromBase64 = async (b64: string) => (await load()).fromBase64(b64);

/** Takes the bytes (moved to the worker, not copied). */
export const scaleImage = async (bytes: Uint8Array, type: string, side: number) => {
  const b = owned(bytes);
  return (await load()).scaleImage(transfer(b, [b.buffer as ArrayBuffer]), type, side);
};

/** Packs the files into a tar; their buffers move to the worker, so the caller must not use them after. */
export const tar = async (files: { path: string; data: Uint8Array; exec: boolean }[]) => {
  const own = files.map((f) => ({ ...f, data: owned(f.data) }));
  return (await load()).tar(transfer(own, own.map((f) => f.data.buffer as ArrayBuffer)));
};
