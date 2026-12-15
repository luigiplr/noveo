// brotli, for the snapshot packed as one stream (scripts/split-disk.mjs, sw/disk-sw.js). Browsers
// decode brotli only as a response's Content-Encoding, and static assets can't send one for a file
// that is brotli already, so the Service Worker decodes it itself with brotli-dec-wasm: a
// maintained 208 KB decoder (no encoder), at about 400 MiB/s on a laptop, faster than fzstd. Its
// Wasm is inlined into the Service Worker's script (vite-sw.ts), made ready the first time a
// stream starts.
import { BrotliDecStream, BrotliStreamResultCode, initSync } from "brotli-dec-wasm/web";

const OUT = 4 * 2 ** 20; // output handed back at a time

/**
 * Starts brotli stream decoders. `wasm()` gives brotli-dec-wasm's Wasm bytes (sw/preview-sw.js:
 * the copy inlined by vite-sw.ts; a test: the package's file), read the first time one starts.
 * Each decoder: push() the stream's bytes in order and take back what they decode to.
 */
export function brotliStreams(wasm) {
  let ready = false;
  return function brotliStream() {
    if (!ready) { initSync({ module: wasm() }); ready = true; }
    const s = new BrotliDecStream();
    return {
      push(input) {
        const out = [];
        for (;;) {
          const r = s.dec(input, OUT);
          out.push(r.buf);
          const code = r.code, used = r.input_offset;
          r.free();
          if (code === BrotliStreamResultCode.NeedsMoreOutput) { input = input.subarray(used); continue; }
          return out;
        }
      },
      free() { try { s.free(); } catch {} },
    };
  };
}
