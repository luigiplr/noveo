// zstd with a dictionary, for a new bake's snapshot as a patch from an older one's (sw/disk-sw.js,
// scripts/split-disk.mjs: zstd --patch-from). fzstd has no dictionaries, and decodes a window this
// large wrong, so this is the official zstd decoder compiled to Wasm (@bokuweb/zstd-wasm). Its
// Wasm (250 KB) is a file of its own, /zstd-dict.wasm (vite-sw.ts), fetched the first time a
// patch is applied: a first visit never loads it.
import { createDCtx, decompressUsingDict, freeDCtx, init } from "@bokuweb/zstd-wasm";

let ready = null;

/** Decodes `data`, a zstd frame made with `dict` as its dictionary (a patch from `dict`). */
export async function decompressWithDict(data, dict) {
  ready ??= init("/zstd-dict.wasm").catch((e) => { ready = null; throw e; });
  await ready;
  const dctx = createDCtx();
  try {
    return decompressUsingDict(dctx, data, dict);
  } finally {
    freeDCtx(dctx);
  }
}
