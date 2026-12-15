// Packed harnesses are same-origin static assets. Fetch, verify and decompress them in the
// browser, then put the plain tar in a guest memfd. The old route sent every 16 KiB through the
// guest HTTP proxy and ran zstd on the emulated CPU. Three 20 MiB parts download at a time.
// One-shot fzstd is much faster than its streaming API; the installer caps the pack's plain size.
import { decompress } from "fzstd";
import type { Shm, ShmFile } from "unkernel/web";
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
  let next = 0, done = 0, lastProgress = performance.now(), file: ShmFile | undefined;
  const advance = (n: number) => {
    done += n;
    const now = performance.now();
    if (now - lastProgress >= 100) { lastProgress = now; progress(done); }
  };
  const workers = Array.from({ length: Math.min(3, pack.parts) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= pack.parts) return;
      const res = await fetch(new URL(pack.base + i, location.origin), { signal: ctl.signal, credentials: "omit" });
      if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
      const expected = Math.min(PACK_PART, pack.size - i * PACK_PART);
      const bytes = new Uint8Array(expected), reader = res.body.getReader();
      let at = 0;
      for (;;) {
        const { done: ended, value } = await reader.read();
        if (ended) break;
        if (at + value.length > expected) throw new Error("The download was larger than its manifest.");
        bytes.set(value, at);
        at += value.length;
        advance(value.length);
      }
      if (at !== expected) throw new Error("The download ended early.");
      parts[i] = bytes;
    }
  });
  try {
    await Promise.all(workers);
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
    await Promise.allSettled(workers);
    if (file) await file.close().catch(() => {});
    throw e;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
