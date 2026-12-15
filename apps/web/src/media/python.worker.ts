// The Web Worker behind python.ts: pythonWork.ts's runner, exposed with comlink. Files the code
// wrote move back to the page instead of being copied.
import { expose, transfer } from "comlink";
import { runPython } from "./pythonWork";

expose({
  async runPython(...args: Parameters<typeof runPython>) {
    const out = await runPython(...args);
    return transfer(out, out.changed.map((f) => f.bytes.buffer as ArrayBuffer));
  },
});
