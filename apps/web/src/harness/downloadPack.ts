// Packed harnesses have same-origin paths (/harness/<id>-<version>/<n>), which the Service Worker
// answers from the asset host (sw/harness-sw.js). Fetch, verify and decompress them in the
// browser, then put the plain tar in a guest memfd. The old route sent every 16 KiB through the
// guest HTTP proxy and ran zstd on the emulated CPU. The 20 MiB parts download PARALLEL.now at a
// time through the shared download code (src/download), with its retries.
// One-shot fzstd is much faster than its streaming API; the installer caps the pack's plain size.
import { decompress } from "fzstd";
import type { Shm, ShmFile } from "unkernel/web";
import { each, fetchBytes, PARALLEL } from "../download/index.ts";
import type { Pack } from "./state";

const PACK_PART = 20 * 2 ** 20;
export const BROWSER_UNPACK_MAX = 256 * 2 ** 20;
export type StagedPack = { file: ShmFile; path: string };

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

/** Stages a checked, unpacked tar in /dev/shm. The caller closes it after the guest runs tar. */
export async function stagePack(shm: Shm, pack: Pack & { unpacked: number }, signal: AbortSignal, progress: (bytes: number, preparing?: boolean) => void): Promise<StagedPack> {
  const ctl = new AbortController();
  const abort = () => ctl.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const parts: (Uint8Array | null)[] = Array.from({ length: pack.parts }, () => null);
  let done = 0, lastProgress = performance.now(), file: ShmFile | undefined;
  const advance = (n: number) => {
    done += n;
    const now = performance.now();
    if (now - lastProgress >= 100) { lastProgress = now; progress(done); }
  };
  const downloads = each(parts.map((_, i) => i), PARALLEL.now, async (i) => {
    parts[i] = await fetchBytes(new URL(pack.base + i, location.origin), {
      init: { signal: ctl.signal, credentials: "omit" },
      expected: Math.min(PACK_PART, pack.size - i * PACK_PART),
      onBytes: advance,
    });
  });
  try {
    await downloads;
    progress(done, true);
    const packed = new Uint8Array(pack.size);
    for (let i = 0, at = 0; i < parts.length; i++) {
      const bytes = parts[i]!;
      packed.set(bytes, at);
      at += bytes.length;
      parts[i] = null;
    }
    if (hex(await crypto.subtle.digest("SHA-512", packed)) !== pack.sha512) throw new Error("The download didn't match its checksum.");
    const plain = decompress(packed, new Uint8Array(pack.unpacked));
    if (plain.length !== pack.unpacked) throw new Error("The unpacked harness didn't match its manifest.");

    const name = `noveo-harness-${crypto.randomUUID()}`;
    file = await shm.create(name, pack.unpacked, { mode: 0o644 });
    for (let at = 0; at < plain.length; at += PACK_PART) await file.write(at, plain.subarray(at, at + PACK_PART));
    return { file, path: `/dev/shm/${name}` };
  } catch (e) {
    ctl.abort();
    await downloads.catch(() => {});
    if (file) await file.close().catch(() => {});
    throw e;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
