// The Web Worker behind typst.ts: typstWork.ts's compiler, exposed with comlink, so a long
// compile never stalls the page. The PDF moves back instead of being copied.
import { expose, transfer } from "comlink";
import { makePdf } from "./typstWork";

expose({
  async makePdf(...args: Parameters<typeof makePdf>) {
    const out = await makePdf(...args);
    return out.pdf ? transfer(out, [out.pdf.buffer as ArrayBuffer]) : out;
  },
});
