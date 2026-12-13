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

/** The bytes go to the worker (a copy, so the caller keeps its own). */
export const pdfText = async (bytes: Uint8Array) => {
  const copy = bytes.slice();
  return (await load()).pdfText(transfer(copy, [copy.buffer]));
};

export const fromBase64 = async (b64: string) => (await load()).fromBase64(b64);

export const scaleImage = async (bytes: Uint8Array, type: string, side: number) => {
  const copy = bytes.slice();
  return (await load()).scaleImage(transfer(copy, [copy.buffer]), type, side);
};

/** Packs the files into a tar; their buffers move to the worker, so the caller must not use them after. */
export const tar = async (files: { path: string; data: Uint8Array; exec: boolean }[]) =>
  (await load()).tar(transfer(files, files.map((f) => f.data.buffer as ArrayBuffer)));
