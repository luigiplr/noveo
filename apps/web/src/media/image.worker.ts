// The Web Worker behind images.ts: imageWork.ts's encoder, exposed with comlink, so a slow
// AVIF encode never stalls the page. The result moves back instead of being copied.
import { expose, transfer } from "comlink";
import { optimizeImage } from "./imageWork";

expose({
  async optimizeImage(...args: Parameters<typeof optimizeImage>) {
    const out = await optimizeImage(...args);
    return transfer(out, [out.bytes.buffer as ArrayBuffer]);
  },
});
