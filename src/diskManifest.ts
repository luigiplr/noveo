// The baked disk's manifest (public/unk/disk.json, written by scripts/bake-disk.mjs), fetched
// once per page: the boot (src/linux.ts) and the early preview (src/early.ts) both read it.
import type { DiskManifest } from "./snapshot";

let manifest: Promise<DiskManifest | null> | undefined;
/** The manifest, or null when it is missing or unreadable. */
export const diskManifest = () =>
  (manifest ??= fetch("/unk/disk.json", { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<DiskManifest>) : null)).catch(() => null));
