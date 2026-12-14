// Snapshots of the running machine (unkernel's vm.snapshot()), so a visit restores Linux
// with `next dev` already up and warm instead of starting it (~16 s on the emulated CPU,
// ~36 s when Turbopack's cache is cold): a restore takes about a second.
//
// Two sources, tried in this order:
//  1. A snapshot this tab took (OPFS, `v0id-snapshots/<disk version>.snap`), after next
//     dev was warm and the disk had been quiet for a while (keepSnapshotFresh). It is valid
//     while the disk is exactly as it was then: its IndexedDB overlay has the same uid and
//     write generation as the snapshot recorded.
//  2. The bake's snapshot (scripts/bake-disk.mjs: disk.json `snapshot`), for a first visit:
//     taken in Node on the very image the page serves, right after next dev answered. Its
//     disk is that image with no overlay, so it is valid only while this tab's overlay for
//     the image is still empty; the overlay store is then given the uid the snapshot is
//     told about here (with unkernel's IdbStore, the class the disk itself uses).
// Anything else (another CPU count, another port, a written overlay, a failed restore)
// boots cold, and the keeper takes a snapshot once next dev is warm.
import type * as Unkernel from "unkernel/web";

/**
 * unkernel's web build (~1 MB), imported on first use so the factory paints before it
 * loads; linux.ts starts the import as soon as it is evaluated.
 */
let unkernelModule: Promise<typeof Unkernel> | undefined;
export const loadUnkernel = () => (unkernelModule ??= import("unkernel/web"));

type KernelSnapshot = ReturnType<typeof Unkernel.decodeSnapshot>;
type VM = { snapshot(o?: { dropCaches?: boolean }): Promise<KernelSnapshot>; stats(): { block?: { writes: number } } };

export type DiskManifest = {
  version: string;
  distro: string;
  distroSha256?: string;
  data: string;
  /** Bytes of the data image (its HttpBase identity has them). */
  size?: number;
  /** The port next dev listens on in the image (its next.config's allowedOrigins). */
  port: number;
  snapshot?: { file: string; cpus: number; memoryMiB: number; bytes: number; raw: number };
};

// Each tab runs its own Linux on a disk slot of its own (src/linux.ts acquireSlot): slot 0 is the
// one disk there always was (its store and snapshot keep their names), slot n > 0 has "-s<n>".
let slot = 0;
export const setSlot = (n: number) => { slot = n; };
export const currentSlot = () => slot;
const slotKey = (m: DiskManifest) => (slot ? `${m.version}-s${slot}` : m.version);
/** The IndexedDB store (persist name) of this slot's writes to this image. */
export const storeName = (m: DiskManifest) => `v0id-disk-${slotKey(m)}`;
/** The data image's URL, as the disk spec gives it (its identity includes it). */
export const dataUrl = (m: DiskManifest) => `/unk/${m.data}`;
const BAKED_UID = "v0id-baked";
const DIR = "v0id-snapshots";

type StoreMeta = { identity?: string; uid?: string; gen: number; reset: boolean; blocks: number };
type Sidecar = { version: string; store: string; uid: string; gen: number; cpus: number; memoryMiB?: number; swap?: string; port: number; bytes: number; takenAt: number };
/**
 * The machine a boot asks for (Settings → Linux). A restore keeps the snapshot's CPUs and
 * memory, so a snapshot of another machine is skipped. `cpus` unset: any count will do.
 */
export type Machine = { cpus?: number; memoryMiB: number; swap: string };
/** Why a snapshot of `got` cannot stand in for `want`, or null when it can. */
export function machineMismatch(want: Machine, got: { cpus: number; memoryMiB?: number; swap?: string }): string | null {
  if (want.cpus !== undefined && want.cpus !== got.cpus) return `it has ${got.cpus} CPUs, Linux is set to ${want.cpus}`;
  const mem = got.memoryMiB ?? 3072; // snapshots from before the setting all had 3072 MiB
  if (want.memoryMiB !== mem) return `it has ${mem} MiB, Linux is set to ${want.memoryMiB}`;
  if (want.swap !== (got.swap ?? "off")) return `its swap is ${got.swap ?? "off"}, Linux is set to ${want.swap}`;
  return null;
}

/** The overlay store's state, read with unkernel's own IdbStore (the one the disk uses). */
async function storeMeta(name: string): Promise<StoreMeta> {
  const { IdbStore } = await loadUnkernel();
  const st = new IdbStore(name);
  try {
    const [m, blocks] = await Promise.all([st.meta(), st.count()]);
    return { identity: m.identity, uid: m.uid, gen: m.gen, reset: m.reset, blocks };
  } finally {
    await st.close();
  }
}
/** Gives a still-empty overlay store the bake snapshot's uid (and the image's identity). */
async function seedStore(name: string, identity: string) {
  const { IdbStore } = await loadUnkernel();
  const st = new IdbStore(name);
  try { await st.putMeta({ identity, uid: BAKED_UID }); } finally { await st.close(); }
}

async function dir() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
}
async function readSidecar(m: DiskManifest): Promise<Sidecar | null> {
  try {
    const f = await (await (await dir()).getFileHandle(`${slotKey(m)}.json`)).getFile();
    return JSON.parse(await f.text());
  } catch {
    return null;
  }
}

export type Restore = { snap: KernelSnapshot; source: "tab" | "bake"; bytes: number; ms: number };

/**
 * A snapshot this boot can restore, or null to boot cold. `log` gets a line saying which
 * and why. The disk spec must be the one diskSpec() gives.
 */
export async function findRestore(m: DiskManifest, port: number, want: Machine, log: (s: string) => void, onProgress?: (loaded: number, total: number) => void): Promise<Restore | null> {
  if (typeof indexedDB === "undefined" || !navigator.storage?.getDirectory) return null;
  const t0 = performance.now();
  const { decodeSnapshot, HttpBase } = await loadUnkernel();
  let meta: StoreMeta;
  try { meta = await storeMeta(storeName(m)); } catch (e) { log(`snapshot: the disk's store cannot be read (${(e as Error).message})`); return null; }
  // Snapshots of other bakes can never restore again (this bake's other slots can).
  try { const d = await dir(); for await (const name of (d as unknown as { keys(): AsyncIterable<string> }).keys()) if (!name.startsWith(m.version)) await d.removeEntry(name).catch(() => {}); } catch {}
  // 1. This tab's own.
  const side = await readSidecar(m);
  const sideMismatch = side && machineMismatch(want, side);
  if (sideMismatch) log(`snapshot: this tab's is of another machine (${sideMismatch})`);
  else if (side && side.store === storeName(m) && side.port === port && !meta.reset && meta.uid === side.uid && meta.gen === side.gen) {
    try {
      const f = await (await (await dir()).getFileHandle(`${slotKey(m)}.snap`)).getFile();
      const snap = decodeSnapshot(new Uint8Array(await f.arrayBuffer()));
      return { snap, source: "tab", bytes: f.size, ms: performance.now() - t0 };
    } catch (e) {
      log(`snapshot: this tab's could not be read (${(e as Error).message})`);
    }
  } else if (side) {
    log(`snapshot: this tab's is stale (the disk was written after it: generation ${meta.gen}, it has ${side.gen})`);
  }
  // 2. The bake's, while the overlay is untouched.
  const b = m.snapshot;
  if (!b || !m.distroSha256) return null;
  if (m.port !== port) { log(`snapshot: the bake's is for port ${m.port}, this page is on ${port}`); return null; }
  if ((navigator.hardwareConcurrency || 0) < b.cpus) { log(`snapshot: the bake's has ${b.cpus} CPUs, this device ${navigator.hardwareConcurrency}`); return null; }
  const bakeMismatch = machineMismatch(want, { cpus: b.cpus, memoryMiB: b.memoryMiB });
  if (bakeMismatch) { log(`snapshot: the bake's is of another machine (${bakeMismatch})`); return null; }
  const fresh = !meta.reset && meta.blocks === 0 && meta.gen === 0 && (meta.uid === undefined || meta.uid === BAKED_UID);
  if (!fresh) return null;
  try {
    // What the kernel's worker will call the image: HttpBase's `${url} ${size} ${ETag}`,
    // with the URL made absolute as the worker gets it, from the same first range request
    // (the Service Worker keeps it).
    const identity = (await HttpBase.open(new URL(dataUrl(m), location.href).href)).identity;
    const raw = await fetchSnapshot(`/unk/${b.file}`, b.raw, b.bytes, onProgress);
    const snap = decodeSnapshot(raw);
    // The bake's machine had the image as a file; here it is the same bytes over HTTP
    // with an empty overlay in IndexedDB, which the store is seeded to be.
    const name = `kwdisk:${storeName(m)}`;
    snap.disks[1] = { name, identity: `store ${name} ${identity} uid=${BAKED_UID}`, gen: 0 };
    await seedStore(storeName(m), identity);
    return { snap, source: "bake", bytes: b.bytes, ms: performance.now() - t0 };
  } catch (e) {
    log(`snapshot: the bake's could not be loaded (${(e as Error).message})`);
    return null;
  }
}

/** Fetches a snapshot file, gunzipping it unless it arrives unpacked (the Service Worker unpacks it). */
async function fetchSnapshot(url: string, raw: number, total: number, onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${url}: HTTP ${r.status}`);
  const reader = r.body.getReader();
  const first = await reader.read();
  if (first.done) throw new Error(`${url}: empty`);
  const gz = first.value[0] === 0x1f && first.value[1] === 0x8b;
  // Unpacked already (the Service Worker unpacks zstd pieces, scripts/split-disk.mjs): count against the raw size.
  if (!gz) total = raw;
  let loaded = first.value.length;
  const counted = new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(first.value); },
    async pull(c) {
      const { done, value } = await reader.read();
      if (done) return c.close();
      loaded += value.length;
      onProgress?.(loaded, total);
      c.enqueue(value);
    },
  });
  const plain: ReadableStream<Uint8Array> = gz ? counted.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>) : counted;
  let out = new Uint8Array(raw);
  let n = 0;
  const rd = plain.getReader();
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    if (n + value.length > out.length) { const bigger = new Uint8Array(Math.max(out.length * 2, n + value.length)); bigger.set(out.subarray(0, n)); out = bigger; }
    out.set(value, n);
    n += value.length;
  }
  return n === out.length ? out : out.subarray(0, n);
}

/** Takes a snapshot of the running machine (it runs on) and keeps it in OPFS for the next visit. */
export async function saveSnapshot(vm: VM, m: DiskManifest, port: number, machine: { memoryMiB: number; swap: string }): Promise<{ bytes: number; gen: number; ms: number; pauseMs: number }> {
  const t0 = performance.now();
  const { encodeSnapshot } = await loadUnkernel();
  const d = await dir();
  await d.removeEntry(`${slotKey(m)}.json`).catch(() => {}); // the sidecar marks a complete snapshot
  // dropCaches: the guest's clean page cache is not saved (re-read from the disk later),
  // which keeps the snapshot to what next dev and the kernel hold.
  const snap = await vm.snapshot({ dropCaches: true });
  const pauseMs = performance.now() - t0;
  const disk = snap.disks[1];
  const uid = /uid=(\S+)$/.exec(disk?.identity ?? "")?.[1];
  if (!disk || !uid || !disk.identity.startsWith(`store kwdisk:${storeName(m)} `)) throw new Error(`the data disk is not the persistent store (${disk?.identity})`);
  let enc: Uint8Array | null = encodeSnapshot(snap);
  const bytes = enc.length;
  const w = await (await d.getFileHandle(`${slotKey(m)}.snap`, { create: true })).createWritable();
  await w.write(enc as Uint8Array<ArrayBuffer>);
  await w.close();
  enc = null;
  const side: Sidecar = { version: m.version, store: storeName(m), uid, gen: disk.gen, cpus: snap.cpus ?? 1, memoryMiB: machine.memoryMiB, swap: machine.swap, port, bytes, takenAt: Date.now() };
  const sw = await (await d.getFileHandle(`${slotKey(m)}.json`, { create: true })).createWritable();
  await sw.write(JSON.stringify(side));
  await sw.close();
  // Older disks' snapshots can never restore again.
  for await (const name of (d as unknown as { keys(): AsyncIterable<string> }).keys()) if (!name.startsWith(m.version)) await d.removeEntry(name).catch(() => {});
  return { bytes, gen: disk.gen, ms: performance.now() - t0, pauseMs };
}

/** Drops this tab's snapshot (e.g. after its restore failed). */
export async function dropSnapshot(m: DiskManifest) {
  try { const d = await dir(); await d.removeEntry(`${slotKey(m)}.json`); await d.removeEntry(`${slotKey(m)}.snap`); } catch {}
}

/**
 * Keeps this tab's snapshot current: whenever the disk has been written since the last
 * one, and then stayed quiet (no block writes, nothing running through exec) for `quietMs`,
 * it takes a new one. A snapshot pauses the guest for a moment (the copy) and the page for
 * the encoding (~0.3 s for ~0.5 GB), so it waits for a quiet spell and runs at most once
 * per `minGapMs`.
 */
export function keepSnapshotFresh(vm: VM, m: DiskManifest, port: number, machine: { memoryMiB: number; swap: string }, opts: { busy: () => boolean; log: (s: string) => void; quietMs?: number; minGapMs?: number; snapshotted?: boolean }) {
  const quietMs = opts.quietMs ?? 12_000, minGapMs = opts.minGapMs ?? 60_000;
  let lastWrites = vm.stats().block?.writes ?? 0;
  let quietSince = performance.now();
  // A restored machine starts as its snapshot: nothing to take until the disk is written.
  let savedAt = opts.snapshotted ? lastWrites : -1;
  let lastTry = -Infinity, running = false;
  const tick = async () => {
    if (running) return;
    const writes = vm.stats().block?.writes ?? 0;
    const now = performance.now();
    if (writes !== lastWrites || opts.busy()) { lastWrites = writes; quietSince = now; return; }
    if (writes === savedAt || now - quietSince < quietMs || now - lastTry < minGapMs) return;
    if (document.visibilityState === "hidden") return;
    running = true;
    lastTry = now;
    try {
      const r = await saveSnapshot(vm, m, port, machine);
      savedAt = vm.stats().block?.writes ?? writes;
      lastWrites = savedAt;
      opts.log(`snapshot kept for the next visit: ${(r.bytes / 2 ** 20).toFixed(0)} MiB in ${(r.ms / 1000).toFixed(1)} s (guest paused ${Math.round(r.pauseMs)} ms; disk generation ${r.gen})`);
    } catch (e) {
      opts.log(`snapshot not taken: ${(e as Error).message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 2000);
  return () => clearInterval(timer);
}
