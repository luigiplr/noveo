// The Web Worker behind webWorker.ts: webWork.ts's functions, exposed with comlink. Big results
// (a repo's tar) move back to the page instead of being copied.
import { expose, transfer } from "comlink";
import * as work from "./webWork";

expose({
  ...work,
  tar: (files: Parameters<typeof work.tar>[0]) => {
    const out = work.tar(files);
    return transfer(out, [out.buffer]);
  },
});
