// Linux in this tab: unkernel (a real Linux kernel compiled to WebAssembly, with an
// emulated aarch64 user space) booted from two images served next to the page:
// Alpine (read-only) and a baked data disk with Bun (no Node) and the starter Next.js app,
// node_modules included (scripts/bake-disk.mjs). The tab's writes to the data disk are
// kept in IndexedDB, so the app survives a reload. Nothing here uses the network:
// the panel reaches `next dev --turbopack` in the guest over vsock (vm.fetch).
import type { BootProgress, createKernel, HostCommand } from "unkernel/web";
import { MISSING_DEPS } from "./harness/guestScripts";
import { GUEST_BUN } from "./guestBun";
import { METRO_ROOT, guestWebSocket } from "./guestws";
import { checkSpace, freeSpace } from "./storage";
import { DAMAGE_PROBE, HANDOFF_GRACE_MS, diskDamage, handoffWaitMs, mayAutoRepair, type RepairMark } from "./diskHealth";
import { dataUrl, dropSnapshot, findRestore, keepSnapshotFresh, loadUnkernel, saveSnapshot, setSlot, storeName, type DiskManifest, type Restore } from "./snapshot";
import * as projects from "./projects";
import { urlProject } from "./projectUrl";
import { diskManifest } from "./diskManifest";
import { bootConfig } from "./projectMemory";
import { cpusOf, linuxConfig, setBootedConfig, setRunning, type LinuxConfig } from "./linuxConfig";
import { FRAMEWORKS, isFrameworkKind } from "./frameworks";
import { projectName } from "./projectNames";
import { HOLDS, markLooked, oneAtATime, parseHolds, SWAP_FILES } from "./projectSaves";
import { OUTPUT_PREVIEW, outputPreview } from "./tools/output";

// unkernel (~1 MB) loads beside the page instead of in front of it: started here, awaited in bootLinux.
void loadUnkernel().catch(() => {});

export const APP_DIR = "/home/user/app";
/**
 * The port next dev listens on in the guest: fixed, whatever origin the factory is served
 * from, so the bake's snapshot (next dev already running) restores on every origin. The
 * page's origin never reaches the guest: a browser Request drops Host, Origin and Sec-*
 * (vm.fetch sends Host: localhost:3000), and the WebSocket handshake names the guest too.
 */
export const NEXT_PORT = 3000;
export type Status = (phase: string, detail?: string) => void;
/**
 * Hosts the guest reaches over plain HTTP, through the page's fetch(). The npm registry
 * allows CORS (checked 2026-12-12; so do nodejs.org/dist/index.json and pypi.org/simple, but
 * not the files they point at, nor GitHub release assets or Alpine's mirrors), so
 * `bun add` works: the disk's registry proxy (packages/guest/bun) reaches http://registry.npmjs.org/.
 */
const NET_ROUTES: Record<string, string> = {
  "registry.npmjs.org": "https://registry.npmjs.org",
  // JSR, through its npm layer (bun add @jsr/<scope>__<name>) and its own files; GitHub's raw files.
  // All allow CORS (checked 2026-12-13).
  "npm.jsr.io": "https://npm.jsr.io",
  "jsr.io": "https://jsr.io",
  "raw.githubusercontent.com": "https://raw.githubusercontent.com",
};

type VM = Awaited<ReturnType<typeof createKernel>>;
let vm: VM;
const decoder = new TextDecoder();
/** The baked disk this boot uses (public/unk/disk.json). */
let disk: DiskManifest | undefined;
/** Where this boot's machine came from: a snapshot (the tab's own or the bake's), or null for a cold boot. */
let restored: "tab" | "bake" | null = null;
/** Guest calls in flight (exec, fetch): a snapshot waits until there are none. */
let inflight = 0;
/** The settings this boot started with (Settings → Linux), read once in bootLinux. */
let cfg: LinuxConfig = linuxConfig();
const machineOf = (c: LinuxConfig) => ({ memoryMiB: c.memoryMiB, swap: c.swap });

// The boot log: unkernel's boot stages, its own log lines and the kernel console, with
// times since the boot started. The UI shows it (bootLog() / onBootLog()).
const bootLines: string[] = [];
const bootListeners = new Set<(line: string) => void>();
let bootT0 = performance.now();
let consoleTail = "";
// The guest has no HTTPS (only NET_ROUTES' plain HTTP), so each HTTPS connect fails at once and
// unkernel logs it: next dev's version check (registry.npmjs.org:443, by its fake address) does
// this once per start, harmlessly. Each such line is kept once.
const netSeen = new Set<string>();
function bootNote(line: string) {
  if (line.startsWith("[net] ")) {
    if (netSeen.has(line)) return;
    netSeen.add(line);
  }
  const text = `[${((performance.now() - bootT0) / 1000).toFixed(3).padStart(8)}] ${line}`;
  bootLines.push(text);
  if (bootLines.length > 2000) bootLines.splice(0, bootLines.length - 2000);
  for (const l of bootListeners) l(text);
}
/** Every boot log line so far. */
export const bootLog = () => bootLines.slice();
// For scripts driving the page (timings): the same log, whatever module instance they reach.
if (typeof window !== "undefined") Object.assign(window, { __bootLog: bootLog, __guestIdleMs: () => guestIdleMs(), __nextLog: () => nextLog(), __guest: (cmd: string, ms?: number) => exec(cmd, ms), __recover: () => ({ saveProjects, repairDisk, resetLinux, takeDiskHere }), __snapshotNow: () => (disk ? saveSnapshot(vm, disk, NEXT_PORT, machineOf(cfg)) : Promise.reject(new Error("not booted"))) });
/** Calls `listener` with each new boot log line; returns the unsubscribe. */
export function onBootLog(listener: (line: string) => void) {
  bootListeners.add(listener);
  return () => bootListeners.delete(listener);
}
const downloadMark = new Map<string, number>();
/** A boot stage from unkernel, or a download's progress (the kernel's, or a snapshot's). */
type Progress = BootProgress | { what: string; loaded: number; total: number; done: boolean };
function describeProgress(p: Progress): string | null {
  if ("loaded" in p && "total" in p) {
    // A line per quarter of each download, not one per chunk.
    const what = String(p.what ?? "download");
    // No length known (a compressed or cached response): only the end, with what came.
    if (!(p.total > 0)) return p.done ? `${what}: done, ${(p.loaded / 2 ** 20).toFixed(1)} MiB` : null;
    const q = p.done ? 4 : Math.floor((4 * p.loaded) / Math.max(1, p.total));
    if ((downloadMark.get(what) ?? -1) >= q) return null;
    downloadMark.set(what, q);
    return `${what}: ${p.done ? "done" : `${q * 25}%`} of ${(p.total / 2 ** 20).toFixed(1)} MiB`;
  }
  switch (p.stage) {
    case "worker": return `kernel worker started (JSPI ${p.jspi ? "yes" : "no"})`;
    case "compile": return "compiling unkernel.wasm";
    case "compiled": return `unkernel.wasm compiled in ${Math.round(p.ms)} ms${p.memory64 ? " (memory64)" : ""}`;
    case "memory": return `guest memory: ${JSON.stringify({ ...p, stage: undefined }).replace(/[{}"]/g, "").replace(/,/g, ", ")}`;
    case "instantiate": return "instantiating the kernel";
    case "start": return `booting: ${p.cmdline}`;
    default: {
      // A stage this build of unkernel doesn't name yet.
      const q: { stage?: unknown } = p;
      return `${String(q.stage)}: ${JSON.stringify({ ...q, stage: undefined })}`;
    }
  }
}

// basePath is how the Service Worker's /preview scope reaches the app; the rest is
// what the guest's next dev needs to answer through it.
const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
export default {
  basePath: "/preview",
  devIndicators: false,
  // The React Compiler, in Turbopack's native (Rust) port: the Babel plugin cost ~0.6 s
  // per edit on the emulated CPU, this costs nothing measurable.
  reactCompiler: true,
  experimental: {
    turbopackRustReactCompiler: true,
    turbopackFileSystemCacheForDev: true,
  },
};
`;

/** Thrown by bootLinux when the data disk (its IndexedDB overlay) does not mount. */
export class DiskBrokenError extends Error {
  constructor(readonly detail: string) {
    super("Linux's disk in this browser is damaged and did not mount. Your projects can still be saved: repair the disk (keeps them) or reset Linux.");
    this.name = "DiskBrokenError";
  }
}
let diskBroken = false;
/** True when this boot found the data disk damaged (bootLinux threw DiskBrokenError). */
export const diskIsBroken = () => diskBroken;

// --- recovery ---------------------------------------------------------------------------
// The guest has no e2fsck, but a damaged journal does not lose the files behind it: ext4
// mounted read-only with `noload` (no journal replay) reads the disk as of its last
// checkpoint. Projects are copied out from there, the overlay is dropped (the baked image
// is whole), and the copy is put back on the next boot.

const RESCUE = "v0id-rescue.tar.gz";
/** Where the guest's /home/user lives on the data disk (the root overlay's upper dir). */
const HOME_ON_DATA = "/mnt/old/distros/alpine/upper/home/user";

/**
 * Reads the user's projects off the damaged disk (read-only, no journal replay) as a
 * .tar.gz: ~/app and ~/projects without node_modules or .next, and ~/.factory (the project
 * list). Kept in OPFS too, so repairDisk/resetLinux can put it back after the reset.
 */
export async function saveProjects(): Promise<Blob> {
  const r = await vm.exec("sh", ["-lc", `set -e
if mountpoint -q /data; then cd /home/user  # mounted after all: read it as it is
else
  mkdir -p /mnt/old
  mountpoint -q /mnt/old || mount -o ro,noload /dev/wdb /mnt/old
  cd ${HOME_ON_DATA}
fi
set --
for d in app projects .factory; do [ -e "$d" ] && set -- "$@" "$d"; done
[ $# -gt 0 ] || { echo "no projects on the disk" >&2; exit 3; }
tar czf - --exclude=node_modules --exclude=.next "$@"`], { user: "root", encoding: "buffer", maxBuffer: 1024 * 2 ** 20 } as Parameters<VM["exec"]>[2]) as unknown as { stdout: Uint8Array; stderr: Uint8Array; exitCode: number };
  if (r.exitCode !== 0) throw new Error(`could not read the projects off the disk: ${decoder.decode(r.stderr).trim()}`);
  const blob = new Blob([r.stdout as Uint8Array<ArrayBuffer>], { type: "application/gzip" });
  const w = await (await (await navigator.storage.getDirectory()).getFileHandle(RESCUE, { create: true })).createWritable();
  await w.write(blob);
  await w.close();
  bootNote(`saved the projects off the damaged disk (${(blob.size / 1024).toFixed(0)} KiB)`);
  return blob;
}

/** Drops this browser's copy of the disk (its overlay and the tab's snapshot) and reloads: Linux starts again from the baked image. */
export async function resetLinux(): Promise<never> {
  const m = disk;
  try { await vm?.stop?.(); } catch {}
  const { resetHttpDisk } = await loadUnkernel();
  if (m) { await resetHttpDisk(storeName(m)); await dropSnapshot(m); }
  location.reload();
  return new Promise<never>(() => {});
}

/**
 * Starts Linux again with the current settings (Settings → Linux): saves the open project,
 * syncs and stops the machine, and reloads. The disk is kept; a snapshot of another machine
 * is skipped at the next boot (findRestore).
 */
export async function restartLinux(): Promise<never> {
  try { await saveOpen(); } catch {}
  try { await vm?.exec("sync"); } catch {}
  try { await vm?.stop?.(); } catch {}
  location.reload();
  return new Promise<never>(() => {});
}

/** saveProjects, then resetLinux; the next boot puts the projects back (restoreRescue). */
export async function repairDisk(): Promise<never> {
  await saveProjects();
  return resetLinux();
}

/** After a reset: the saved projects go back into the fresh disk, then the copy is dropped. */
async function restoreRescue(): Promise<"none" | "restored" | "failed"> {
  let file: File;
  const root = await navigator.storage.getDirectory().catch(() => null);
  try { file = await (await root!.getFileHandle(RESCUE)).getFile(); } catch { return "none"; }
  const r = await vm.exec("sh", ["-lc", `cd ~ && rm -rf app.rescued && mkdir app.rescued && tar xzf - -C app.rescued && for d in app projects .factory; do [ -e app.rescued/$d ] || continue; if [ $d = app ]; then (cd app.rescued/app && tar cf - .) | (cd ~/app && tar xf -); else rm -rf ~/$d && mv app.rescued/$d ~/$d; fi; done && rm -rf app.rescued && sync`], { input: new Uint8Array(await file.arrayBuffer()) });
  if (r.exitCode !== 0) { bootNote(`the saved projects could not be put back: ${r.stderr.trim()}`); return "failed"; }
  await root!.removeEntry(RESCUE).catch(() => {});
  bootNote("put the projects saved off the damaged disk back");
  return "restored";
}

// --- damage found at boot -----------------------------------------------------------------
// A damaged disk is rebuilt without asking: the projects are copied off it (saveProjects), this
// browser's overlay and the tab's snapshot are dropped (resetLinux, which reloads), and the next
// boot puts the projects back (restoreRescue). Once per disk store in AUTO_REPAIR_WINDOW_MS
// (diskHealth.ts): damaged again that soon, the repair card shows instead of a loop.

const REPAIR_MARK = "v0id.autoRepair"; // sessionStorage: RepairMark of the last automatic rebuild
const REPAIR_NOTE = "v0id.repaired"; // sessionStorage: "rescued" or "saved", for the note after it

/** Why the data disk is damaged (it did not mount, or it mounted with ext4/jbd2/overlayfs errors), or null. */
async function dataDiskDamage(): Promise<string | null> {
  if ((await vm.exec("sh", ["-lc", "mountpoint -q /data"])).exitCode !== 0) {
    const why = (await vm.exec("sh", ["-lc", "dmesg | grep -iE 'jbd2|ext4-fs|kw-data' | tail -4"], { user: "root" })).stdout.trim();
    return `the data disk did not mount${why ? `\n${why}` : ""}`;
  }
  return diskDamage((await vm.exec("sh", ["-c", DAMAGE_PROBE], { user: "root" })).stdout);
}

/** Rebuilds the damaged disk (the page reloads) when it may; returns when it may not or could not. */
async function autoRepair(m: DiskManifest) {
  const store = storeName(m);
  let last: RepairMark | null = null;
  try { last = JSON.parse(sessionStorage.getItem(REPAIR_MARK) ?? "null"); } catch {}
  if (!mayAutoRepair(last, store, Date.now())) { bootNote("the disk was rebuilt a moment ago and is damaged again: not rebuilding it by itself"); return; }
  // No sessionStorage, no loop guard: leave it to the repair card.
  try { sessionStorage.setItem(REPAIR_MARK, JSON.stringify({ store, at: Date.now() } satisfies RepairMark)); } catch { return; }
  let note: "rescued" | "saved" = "rescued";
  try {
    await saveProjects();
  } catch (e) {
    // Every project's files are also kept in this browser (src/projects.ts) as of their last save.
    note = "saved";
    bootNote(`the projects could not be read off the damaged disk (${(e as Error).message}); their last save in this browser is kept`);
  }
  try { sessionStorage.setItem(REPAIR_NOTE, note); } catch {}
  bootNote("rebuilding the disk from the baked image");
  try {
    await resetLinux();
  } catch (e) {
    bootNote(`the disk could not be rebuilt (${(e as Error).message})`);
    try { sessionStorage.removeItem(REPAIR_NOTE); } catch {}
  }
}

let rescueOutcome: "none" | "restored" | "failed" = "none";
/** After a boot that followed an automatic rebuild: the line to show the user, once; else null. */
export function takeRepairNote(): string | null {
  let note: string | null = null;
  try { note = sessionStorage.getItem(REPAIR_NOTE); sessionStorage.removeItem(REPAIR_NOTE); } catch {}
  if (!note) return null;
  return note === "rescued" && rescueOutcome !== "failed"
    ? "The Linux disk was damaged, so it was rebuilt. Your projects are back."
    : "The Linux disk was damaged, so it was rebuilt. Your projects are back as last saved. Changes from the last few seconds may be lost.";
}

// --- the hand-off between kernels on one disk ---------------------------------------------
// The page that holds a disk's lock beats into localStorage (every few seconds, and as it is
// hidden or closed); the next holder waits until that page has been gone HANDOFF_GRACE_MS, so
// the old kernel worker, which can outlive its page for a moment, has stopped writing
// (src/diskHealth.ts says why).
const beatKey = (lock: string) => `v0id.kernel.${lock}`;
let beatTimer: ReturnType<typeof setInterval> | undefined;
function startHeartbeat(lock: string) {
  const beat = () => { try { localStorage.setItem(beatKey(lock), String(Date.now())); } catch {} };
  beat();
  clearInterval(beatTimer);
  beatTimer = setInterval(beat, 2000);
  addEventListener("pagehide", beat);
  document.addEventListener("visibilitychange", beat);
}
/** Reads the last holder's beat now (call it before startHeartbeat) and resolves once its grace is over. */
function waitForHandoff(lock: string): Promise<void> {
  let last: number | null = null;
  try { const v = localStorage.getItem(beatKey(lock)); if (v) last = Number(v); } catch {}
  const ms = handoffWaitMs(last, Date.now());
  if (!ms) return Promise.resolve();
  bootNote(`waiting ${ms} ms for the kernel that had this disk before to stop`);
  return new Promise((r) => setTimeout(r, ms));
}

/** Thrown when every disk slot is taken: `tabs` other pages of this browser run Linux (0: unknown). */
export class DiskInUseError extends Error {
  constructor(tabs = 0) {
    super(tabs
      ? `Linux is already running in ${tabs} other tabs, the most this browser can run. Close one, or move Linux here.`
      : "Linux is already running in other tabs, the most this browser can run. Close one, or move Linux here.");
    this.name = "DiskInUseError";
  }
}
// Another tab can ask for the disk ("Move it here"): the holder syncs, stops its kernel and
// lets go of the lock, and its page says Linux moved (onDiskReleased).
const diskChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("v0id-disk") : null;
let releaseLock: (() => void) | null = null;
const releasedListeners = new Set<() => void>();
/** Calls `listener` when this page gave its disk to another tab (it then has no Linux). */
export function onDiskReleased(listener: () => void) {
  releasedListeners.add(listener);
  return () => releasedListeners.delete(listener);
}
diskChannel?.addEventListener("message", async (e: MessageEvent) => {
  if (e.data?.type !== "release-request" || !releaseLock || e.data.name !== lockName) return;
  bootNote("another tab asked for the disk: syncing, stopping Linux here and letting go of it");
  try { await vm?.exec("sync"); } catch {}
  try { await vm?.stop?.(); } catch {}
  diskGone = true;
  setHealth("down", "Linux moved to another tab");
  clearInterval(beatTimer); // the other tab beats for this disk from now on
  clearTimeout(saveTimer);
  const release = releaseLock;
  releaseLock = null;
  release();
  for (const l of releasedListeners) l();
});
let lockName = "";
/** The slots' lock names, set when all of them were taken: "Move it here" asks one holder to pause. */
let fullSlots: string[] = [];
/** This page gave its disk away: its kernel is stopped and nothing should run there. */
let diskGone = false;

/**
 * "Move it here": asks the tab that holds the disk (when all are taken, one of them) to pause and let go of it, waits (at most 20 s) until
 * it has, and reloads this page, which then boots with it.
 */
export async function takeDiskHere(): Promise<void> {
  // Every slot taken (this page has no disk): ask the holder of one slot, this tab's own from last time if it has one, to pause.
  const name = lockName || fullSlots[Math.max(0, Math.min(fullSlots.length - 1, Number((() => { try { return sessionStorage.getItem("v0id.slot"); } catch { return 0; } })()) || 0))] || (disk ? storeName(disk) : "");
  if (!name || !navigator.locks) { location.reload(); return; }
  diskChannel?.postMessage({ type: "release-request", name });
  const free = await new Promise<boolean>((resolve) => {
    navigator.locks.request(name, { signal: AbortSignal.timeout(20_000) }, () => resolve(true)).catch(() => resolve(false));
  });
  if (!free) throw new Error("The other tab did not let go of the disk. Close it, then reload this one.");
  location.reload();
}

/** Disk slots, so that many tabs each run their own Linux (snapshot.ts setSlot). */
const SLOTS = 8;
/**
 * Takes a disk slot's Web Lock for this page's life. A reload goes back to its own slot (waiting
 * a few seconds for the page it replaces to let go); a new tab takes the first free one. All
 * taken: DiskInUseError.
 */
async function acquireSlot(m: DiskManifest, status: Status) {
  if (!navigator.locks) return; // no Web Locks: nothing to coordinate with
  const nameOf = (n: number) => (n ? `v0id-disk-${m.version}-s${n}` : `v0id-disk-${m.version}`);
  const take = (n: number, opts: LockOptions) => new Promise<boolean>((resolve) => {
    navigator.locks.request(nameOf(n), opts, (lock) => {
      if (!lock) { resolve(false); return; }
      resolve(true);
      return new Promise<void>((r) => { releaseLock = r; }); // held until the page goes away, or "Move it here" elsewhere
    }).catch(() => resolve(false)); // aborted
  });
  const claim = (n: number) => {
    setSlot(n);
    lockName = nameOf(n);
    try { sessionStorage.setItem("v0id.slot", String(n)); } catch {}
    if (n) bootNote(`another tab has Linux's first disk: this tab runs its own, slot ${n}`);
  };
  let mine: number | null = null;
  try { const s = sessionStorage.getItem("v0id.slot"); if (s !== null) mine = Number(s); } catch {}
  if (mine !== null && mine >= 0 && mine < SLOTS) {
    if (await take(mine, { ifAvailable: true })) return claim(mine);
    status("waiting", "disk-lock");
    if (await take(mine, { signal: AbortSignal.timeout(4000) })) return claim(mine);
  }
  for (let n = 0; n < SLOTS; n++) if (n !== mine && (await take(n, { ifAvailable: true }))) return claim(n);
  // How many pages hold a slot, so a report of this says whether it really was that many tabs.
  const names = new Set(Array.from({ length: SLOTS }, (_, n) => nameOf(n)));
  const held = (await navigator.locks.query?.().catch(() => null))?.held?.filter((l) => l.name && names.has(l.name)).length ?? 0;
  fullSlots = Array.from({ length: SLOTS }, (_, n) => nameOf(n));
  bootNote(`every disk slot is in use by other tabs (${held} of ${SLOTS} held)`);
  throw new DiskInUseError(held);
}

/**
 * Settles once boot has put its project on the disk: a project made or opened before then (a
 * first visit that starts with New project or a backup) waits for it instead of reaching a
 * machine that isn't there. A failed boot rejects the waiters; a later boot starts a new wait.
 */
let diskReady = settleable();
function settleable() {
  let resolve!: () => void, reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

export async function bootLinux(status: Status) {
  try {
    await bootLinuxOnce(status);
  } catch (e) {
    diskReady.reject(e);
    diskReady = settleable();
    throw e;
  }
}

async function bootLinuxOnce(status: Status) {
  if (!crossOriginIsolated) throw new Error("The page is not cross-origin isolated (COOP/COEP headers missing).");
  status("booting", "Linux (unkernel)");
  bootT0 = performance.now();
  bootNote(`unkernel: ${navigator.hardwareConcurrency} host threads, cross-origin isolated`);
  cfg = await bootConfig(); // the defaults, with the own settings of the project this tab opens
  setBootedConfig(cfg);
  const cpus = cpusOf(cfg);
  bootNote(`settings: ${cfg.cpus === "auto" ? `${cpus} CPUs (auto)` : `${cpus} CPUs`}, ${cfg.memoryMiB} MiB, JIT ${cfg.jit ? "on" : "off"}, swap ${cfg.swap}${cfg.snapshots ? "" : ", no snapshots"}`);
  // The baked images (scripts/bake-disk.mjs): each bake has its own data disk name.
  const manifest = await diskManifest();
  if (!manifest) throw new Error("The Linux disk is missing: run `node scripts/bake-disk.mjs` (it writes public/unk/).");
  disk = manifest;
  bootNote(`disk ${manifest.data} (baked ${manifest.version})`);
  // The Service Worker keeps the images' blocks; tell it which disk is current.
  navigator.serviceWorker?.controller?.postMessage({ type: "disk-version", data: manifest.data });
  // One kernel per disk: two tabs (or a reload racing the page it replaces) that both mount the
  // IndexedDB overlay interleave their writes and corrupt ext4's journal ("JBD2: Invalid
  // checksum recovering data block", reproduced with two tabs, 3 of 3 runs). The lock is held
  // for this page's life and released when it goes away. The kernel of the page this one
  // replaces can still be writing for a moment after that (waitForHandoff), so nothing reads or
  // writes the overlay (findRestore checks its generation) before it has stopped.
  await acquireSlot(manifest, status);
  const lock = lockName || storeName(manifest);
  const handoff = waitForHandoff(lock);
  startHeartbeat(lock);
  await handoff;
  // The machine as it was with next dev up and warm, if there is one this disk can resume
  // (src/snapshot.ts): restoring it takes about a second; starting next dev ~16 s.
  status("booting", "Linux (unkernel)");
  const want = { ...(cfg.cpus === "auto" ? {} : { cpus }), ...machineOf(cfg) };
  // A paired Noveo Relay's Wisp server, asked while the snapshot loads (src/guestWisp.ts).
  const wispAsk = import("./guestWisp").then((m) => m.relayWisp(), () => null);
  const restore = !cfg.snapshots ? null : await findRestore(manifest, NEXT_PORT, want, bootNote, (loaded, total) => {
    const line = describeProgress({ what: "snapshot", loaded, total, done: loaded >= total });
    if (line) bootNote(line);
  });
  const { createKernel } = await loadUnkernel();
  const wisp = await wispAsk;
  const options = (r?: Restore) => ({
    worker: true,
    cpus: r ? r.snap.cpus ?? 1 : cpus,
    memoryMiB: cfg.memoryMiB,
    jit: cfg.jit, // hot aarch64 code compiled to wasm while it runs
    // Packed CLI parts go straight into a guest memfd, not through the HTTP proxy's 16 KiB frames.
    // A restore needs the devices its snapshot has: without this one, CLIs install the slower way.
    shm: !r || !!r.snap.devices.shm,
    // Swap (cold boots only; a restore keeps the snapshot's): compressed RAM, or a file on the data disk behind zswap.
    ...(cfg.swap === "zram" ? { zram: true } : cfg.swap === "zswap" ? { zswap: true } : {}),
    // Known by its SHA-256, so the bake's snapshot (taken from a file) matches it.
    distro: { kind: "http", url: `/unk/${manifest.distro}`, ...(manifest.distroSha256 ? { sha256: manifest.distroSha256 } : {}) },
    // The tab's changes are kept in IndexedDB, one store per baked image (a new bake
    // starts clean instead of laying old writes over new blocks).
    disks: [{ kind: "http", url: dataUrl(manifest), persist: storeName(manifest) }],
    // Without Relay, plain HTTP to NET_ROUTES' hosts is answered with the page's own fetch()
    // (unkernel's fetchRoutes), for disks baked before the guest's proxy (src/guestNet.ts).
    // With Relay every connection, including those hosts, uses Wisp. The bake's snapshot has a
    // network card too (the default MAC), so this must stay given; its backend is this boot's.
    net: { kind: "net", backend: { kind: "wisp", servers: wisp?.servers ?? [], routes: wisp ? [] : NET_ROUTES } },
    ...(r ? { restore: r.snap, transferRestore: true } : {}),
    onProgress: (p: unknown) => {
      const line = describeProgress(p as Progress);
      if (line) bootNote(line);
    },
    log: (msg: string) => bootNote(wisp ? wisp.redact(msg) : msg),
  }) as Parameters<typeof createKernel>[0] & { worker: true };
  try {
    restored = null;
    if (restore) {
      const t = performance.now();
      try {
        vm = await createKernel(options(restore));
        // A machine that resumed but doesn't answer is stopped, and Linux boots cold instead.
        // (Development: sessionStorage v0id.fault=hung-restore acts as if it didn't.)
        const hung = import.meta.env.DEV && sessionStorage.getItem("v0id.fault") === "hung-restore";
        if (hung || !(await Promise.race([vm.exec("true").then((r) => r.exitCode === 0, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 20_000))]))) {
          try { await vm.stop?.(); } catch {}
          // Its worker may still be ending (see waitForHandoff): the cold boot opens the disk after that.
          await new Promise((r) => setTimeout(r, HANDOFF_GRACE_MS));
          throw new Error("the restored machine did not answer");
        }
        restored = restore.source;
        bootNote(`restored the ${restore.source === "tab" ? "tab's" : "bake's"} snapshot (${(restore.bytes / 2 ** 20).toFixed(0)} MiB, loaded in ${(restore.ms / 1000).toFixed(1)} s, resumed in ${((performance.now() - t) / 1000).toFixed(1)} s): next dev is already running`);
      } catch (e) {
        bootNote(`snapshot not restored (${(e as Error).message}); booting cold`);
        if (restore.source === "tab") await dropSnapshot(manifest);
      }
    }
    if (!restored) vm = await createKernel(options());
    // Count what runs in the guest, so a snapshot waits for a quiet moment.
    for (const k of ["exec", "fetch"] as const) {
      const f = (vm[k] as (...a: unknown[]) => Promise<unknown>).bind(vm);
      (vm as unknown as Record<typeof k, unknown>)[k] = (...a: unknown[]) => { inflight++; return f(...a).finally(() => inflight--); };
    }
    // The kernel console (dmesg, init), line by line.
    vm.onOutput((bytes) => {
      consoleTail += decoder.decode(bytes, { stream: true });
      const lines = consoleTail.split(/\r?\n/);
      consoleTail = lines.pop() ?? "";
      for (const l of lines) if (l.trim()) bootNote(l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""));
    });
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    if (/404|not found|fetch/i.test(msg)) throw new Error(`The Linux disk images are missing: run \`node scripts/bake-disk.mjs\` (${msg})`, { cause: e });
    throw e;
  }
  // The data disk must be whole: a corrupt overlay (two kernels once wrote it at the same time)
  // leaves /data unmounted, or mounted with ext4 checksum errors and the root overlay read-only.
  // It is rebuilt by itself once (autoRepair: the page reloads); otherwise the machine stays up
  // so the user's files can be saved from it (the repair card: saveProjects, repairDisk, resetLinux).
  const damage = await dataDiskDamage();
  if (damage) {
    diskBroken = true;
    bootNote(`the data disk is damaged (${damage.replace(/\s+/g, " ").slice(0, 300)})`);
    await autoRepair(manifest);
    throw new DiskBrokenError(damage);
  }
  rescueOutcome = await restoreRescue();
  // The project this tab opens: its files onto this disk (src/projects.ts).
  status("booting", "project");
  await openAtBoot(status);
  diskReady.resolve();
  // Next.js projects only: another kind's project (src/frameworks.ts) has no use for it.
  await keepConfig();
  // The panel's pages take their WebSocket from here (the bridge injects the shim that
  // asks for it): Next's dev client needs one to the guest, for HMR and to hydrate.
  Object.assign(window, { __factoryWS: guestWebSocket((port) => vm.connect(port), NEXT_PORT, "/preview", METRO_ROOT) });
  const st = vm.stats?.() as { cpus?: number } | undefined;
  setRunning({ cpus: st?.cpus ?? cpus, memoryMiB: vm.memoryMiB ?? cfg.memoryMiB });
  // The guest's network (src/guestNet.ts): set up beside the first prompt, not in front of it.
  void import("./guestNet").then((m) => m.startGuestNet(vm as unknown as Parameters<typeof m.startGuestNet>[0], bootNote, { direct: !!wisp })).catch(() => {});
  bootNote(`Linux up: ${st?.cpus ?? cpus} CPUs, ${vm.memoryMiB ?? cfg.memoryMiB} MiB; app at ${APP_DIR}`);
  status("ready");
}

function abs(path: string) {
  const clean = path.replace(/^\/+/, "").replace(/^home\/user\/app\/?/, "");
  if (clean.split("/").includes("..")) throw new Error("Paths stay inside the app.");
  return `${APP_DIR}/${clean}`;
}

// The guest keeps writes in its page cache; a `sync` sends them to the disk, whose
// overlay is in IndexedDB, so they survive a reload. Debounced after every change, and
// at once when the tab is hidden or closed.
let syncTimer: ReturnType<typeof setTimeout> | undefined;
function syncSoon(ms = 250) {
  saveSoon();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void vm?.exec("sync").catch(() => {}), ms);
}
if (typeof document !== "undefined") {
  const now = () => { if (vm) void vm.exec("sync").catch(() => {}); };
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && now());
  addEventListener("pagehide", now);
}

/** Runs a shell command line in the app directory and returns its output. */
let outputSeq = 0;

export async function exec(command: string, timeoutMs = 120_000, signal?: AbortSignal): Promise<{ code: number | null; output: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  // A caller's cancel (Ctrl+C in a terminal) kills the program in the guest too.
  signal?.addEventListener("abort", () => ctl.abort(), { once: true });
  try {
    await thaw();
    const r = await vm.exec("sh", ["-lc", command], { cwd: APP_DIR, signal: ctl.signal });
    syncSoon();
    const output = (r.stdout + r.stderr).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    if (output.length > OUTPUT_PREVIEW) {
      const path = `/tmp/noveo/output/${Date.now()}-${++outputSeq}.log`;
      try {
        await writeGuestFile(path, output);
        return { code: r.exitCode, output: outputPreview(output, path) };
      } catch {
        // A scratch-file failure must not hide the command's own result.
      }
    }
    return { code: r.exitCode, output };
  } catch (e) {
    if (signal?.aborted) return { code: 130, output: "[cancelled]" };
    if (ctl.signal.aborted) return { code: null, output: `[stopped after ${Math.round(timeoutMs / 1000)} s]` };
    return { code: 1, output: String((e as Error).message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

export async function readFile(path: string): Promise<string | null> {
  // Tool output is a guest scratch file, not a project path. All other reads stay under app.
  const full = path.startsWith("/tmp/noveo/") && !path.split("/").includes("..") ? path : abs(path);
  const r = await vm.exec("cat", [full], { encoding: "buffer" });
  return r.exitCode === 0 ? decoder.decode(r.stdout) : null;
}

/**
 * Writes a file whole, atomically: into a temp file beside it, then renamed over it. next dev's
 * watcher never sees it empty or half written (`cat > file` truncates first), so a save can't
 * hand Turbopack a broken module mid-write.
 */
const WRITE = 'set -e; d=$(dirname "$1"); mkdir -p "$d"; t=$(mktemp "$d/.fx-write.XXXXXX"); trap \'rm -f "$t"\' EXIT; cat > "$t"; chmod 644 "$t"; mv -f "$t" "$1"; trap - EXIT';
/** Guest memfds for large binary transfers. Undefined on a kernel without the shm device. */
export const guestSharedMemory = () => vm.shm;

/** Writes a file anywhere in the guest (a scratch file under /tmp), not synced to the project. */
export async function writeGuestFile(full: string, content: string) {
  const r = await vm.exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", full], { input: content });
  if (r.exitCode !== 0) throw new Error(`could not write ${full}: ${r.stderr}`);
}

export async function writeFile(path: string, content: string | Uint8Array) {
  const full = abs(path);
  const r = await vm.exec("sh", ["-c", WRITE, "sh", full], { input: content });
  if (r.exitCode !== 0) throw new Error(`could not write ${path}: ${r.stderr}`);
  syncSoon();
}

/** App-relative paths of the app's own files (no node_modules, .next or .git). */
export async function listFiles(): Promise<string[]> {
  const r = await vm.exec("sh", ["-lc", `cd ${APP_DIR} && find . \\( ${PRUNE_NAMES} \\) -prune -o -type f -print`]);
  return r.stdout.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter((f) => f && f !== "package-lock.json" && f !== "next-env.d.ts").sort();
}

// next dev's start, in the guest: the same command as scripts/bake-disk.mjs (START_NEXT there),
// on Bun (src/guestBun.ts): `bun --bun` runs the tool's `#!/usr/bin/env node` script on Bun.
// Another framework's project (src/frameworks.ts) starts its own dev server the same way, on the
// same port and base path, logging to the same file.
const devStart = () => {
  const cmd = isFrameworkKind(openKind) ? FRAMEWORKS[openKind].dev : `${GUEST_BUN} --bun node_modules/.bin/next dev --turbopack -p ${NEXT_PORT}`;
  return `cd ${shQuote(devDirectory())} && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 NUXT_TELEMETRY_DISABLED=1 setsid nohup ${cmd} >> /tmp/next.log 2>&1 &)`;
};
/** Every kind's dev server process, for pkill. */
// Node names next dev's server next-server; on Bun it keeps its script's name.
const DEV_PROCESSES = ["next-serve[r]", "lib/start-serve[r]", "bin/nex[t] dev", "[p]ool_entry", ...new Set(Object.values(FRAMEWORKS).map((f) => f.process))].join("|");
// Stops next dev and whatever else is in its way: a process still on its port (a stray
// `node server.js`, a second next dev the agent started) or one holding its .next/dev/lock
// ("Another next dev server is already running"). A shell whose own command line holds the
// start command would match the pattern, so this runs as its own call.
const NEXT_STOP = `pkill -9 -f '${DEV_PROCESSES}'; fuser -k -9 ${NEXT_PORT}/tcp >/dev/null 2>&1; find ${APP_DIR} -path '*/node_modules' -prune -o -path '*/.next/dev/lock' -exec fuser -k -9 {} + >/dev/null 2>&1; true`;


// A hidden tab's dev server can rest (src/ui/devFreeze.ts says when): SIGSTOP holds every dev
// process where it is, so it costs no CPU and comes back warm on SIGCONT, with no restart.
// Anything that talks to the guest for real (exec, a shell, the app's port) thaws it first.
let frozen = false;
/** Stops (true) or resumes (false) the dev server's processes. */
export async function freezeDev(on: boolean) {
  if (on === frozen || !vm || diskGone) return;
  if (on && (nextPaused || restarting || installing)) return;
  frozen = on;
  await vm.exec("sh", ["-c", `pkill -${on ? "STOP" : "CONT"} -f '${DEV_PROCESSES}'; true`]).catch(() => {});
  bootNote(on ? "dev server resting while the tab is hidden" : "dev server resumed");
}
let usedAt = 0;
const thaw = () => { usedAt = performance.now(); return frozen ? freezeDev(false) : undefined; };
/** Milliseconds since something last used the guest for real (an exec, a shell, a request to the app). */
export const guestIdleMs = () => performance.now() - usedAt;

/**
 * The guest's memory now (src/memoryWatch.ts): total and available KiB, and the OOM killer's
 * count since boot. Doesn't wake a frozen dev server or count as use. Null while Linux is down.
 */
export async function guestMemory(): Promise<{ totalKiB: number; availableKiB: number; oomKills: number } | null> {
  if (!vm || frozen || diskGone) return null;
  const r = await vm.exec("sh", ["-c", "cat /proc/meminfo /proc/vmstat"]).catch(() => null);
  if (!r || r.exitCode !== 0) return null;
  const num = (key: string) => Number(new RegExp(`^${key}:?\\s+(\\d+)`, "m").exec(r.stdout)?.[1] ?? NaN);
  const out = { totalKiB: num("MemTotal"), availableKiB: num("MemAvailable"), oomKills: num("oom_kill") || 0 };
  return Number.isFinite(out.totalKiB) && Number.isFinite(out.availableKiB) ? out : null;
}

let nextUp: Promise<number> | undefined;
/**
 * Starts next dev --turbopack in the guest (unless a restored snapshot has it running);
 * resolves with ms until it answers. If it keeps exiting or never answers, the repairs
 * in restartPreview run before this gives up.
 */
export function startNext(): Promise<number> {
  return (nextUp ??= startNextOnce().catch((e) => { nextUp = undefined; throw e; }));
}
async function startNextOnce(): Promise<number> {
  const t0 = performance.now();
  await launchDev();
  const got = await waitUp(300_000);
  if (got !== "up") {
    bootNote(`next dev did not come up (${got === "exited" ? "it exited" : "no answer within 5 minutes"}); repairing it`);
    // Down after the repairs: the watchdog tries again later, and this resolves once it is up.
    // Meanwhile the preview stays on the in-tab build.
    await restartPreview().catch(() => {
      watchNext();
      return new Promise<void>((resolve) => { const off = onPreviewHealth((h) => { if (h === "up") { off(); resolve(); } }); });
    });
  }
  const ms = Math.round(performance.now() - t0);
  bootNote(`next dev answered after ${(ms / 1000).toFixed(1)} s`);
  // From now on keep a snapshot of the warm machine for the next visit.
  if (disk && cfg.snapshots) keepSnapshot(disk); // Settings → Linux can turn snapshots off
  void checkSpace(bootNote);
  setHealth("up");
  watchNext();
  return ms;
}

/** Takes on the dev server a restored snapshot or the agent left running, or starts the project's own. */
async function launchDev() {
  // A restored snapshot keeps the dev server it was taken with: the bake's is next dev, which
  // isn't this project's when another stack is open (and answering, it would never be replaced).
  // Only the open project's own dev server is taken on.
  let running = restored !== null && !openWorkdir && (await nextProcessAlive());
  if (restored && !running) {
    bootNote(`the snapshot's dev server isn't this ${openKind} project's: starting its own`);
    await vm.exec("sh", ["-lc", NEXT_STOP]);
  }
  // One taken while it rested (freezeDev) would come back stopped, holding its port and never answering.
  if (running) await vm.exec("sh", ["-c", `pkill -CONT -f '${DEV_PROCESSES}'; true`]).catch(() => {});
  // Already listening (the agent ran restart-next): take it on rather than start a second one.
  if (!running) running = !restored && (await nextListening(3000)) === "ok";
  if (!running && (await noModules())) await installPackages("this project's first start");
  if (!running) await vm.exec("sh", ["-lc", devStart()]);
  bootNote(running ? "the dev server is running (restored)" : "starting the dev server");
}

/**
 * Waits up to `ms` for the dev server to answer: "up", "exited" (its process is gone: the
 * emulated CPU can kill Node outright), or "timeout". The pings are short, so one sent while
 * the server restarts itself (a next.config change) is retried instead of waited on.
 */
async function waitUp(ms: number): Promise<"up" | "exited" | "timeout"> {
  const until = performance.now() + ms;
  let lastCheck = performance.now();
  while (performance.now() < until) {
    if (await nextAnswers()) return "up";
    await new Promise((r) => setTimeout(r, 500));
    if (performance.now() - lastCheck > 5000) {
      lastCheck = performance.now();
      if (!(await nextProcessAlive())) return "exited";
    }
  }
  return "timeout";
}

/** The tab's snapshot keeper; a full disk (quota) makes room once, and stops it the second time. */
// Some keys pass through guest memory (a deploy's token, a harness's key), and a snapshot saves
// that memory: once any were written this boot, no snapshot is taken until Linux starts again.
// Freed pages are not wiped, so removing them later would not be enough.
let secretsInMemory = false;
/** Called before secrets are written into the guest: snapshots stop for the rest of this boot. */
export const holdSnapshots = () => { if (!secretsInMemory) bootNote("snapshots paused until Linux restarts: a key is in its memory"); secretsInMemory = true; };

function keepSnapshot(m: DiskManifest) {
  let full = 0;
  const stop = keepSnapshotFresh(vm, m, NEXT_PORT, machineOf(cfg), {
    busy: () => inflight > 0 || secretsInMemory,
    snapshotted: restored !== null,
    log: (line) => {
      bootNote(line);
      if (!/quota/i.test(line)) return;
      if (++full >= 2) { stop(); bootNote("snapshots stopped: this browser is out of storage"); return; }
      void freeSpace(bootNote);
    },
  });
}

// --- next dev's health ---------------------------------------------------------------
// Once up, next dev is watched: if its process is gone or it stops answering (an emulator
// trap, an agent's `rm -rf .next`, a crash), it is started again, with backoff and
// repairs, and the page hears "restarting" / "up" / "down" (onPreviewHealth), with a line
// saying what is being done, instead of a stale preview.

export type PreviewHealth = "starting" | "up" | "restarting" | "down";
let health: PreviewHealth = "starting";
let healthNote: string | undefined;
const healthListeners = new Set<(h: PreviewHealth, detail?: string) => void>();
function setHealth(h: PreviewHealth, detail?: string) {
  if (h === health && detail === healthNote) return;
  health = h;
  healthNote = detail;
  for (const l of healthListeners) l(h, detail);
}
/** The preview's next dev: starting, up, restarting, or down (gave up; restartPreview() tries again). */
export const previewHealth = () => health;
/** Whether next dev listens now (a connect, no request): a restored snapshot has it, or the agent started it. */
export const nextIsUp = async () => (await nextListening(3000)) === "ok";

/**
 * Calls `listener` with next dev's health now and whenever it changes; returns the unsubscribe.
 * `detail` is a short line for the user while it is restarting or down ("Clearing the build cache").
 */
export function onPreviewHealth(listener: (h: PreviewHealth, detail?: string) => void) {
  healthListeners.add(listener);
  listener(health, healthNote);
  return () => healthListeners.delete(listener);
}

/**
 * Whether the dev server's event loop answers within `timeoutMs`. By default a request for a
 * static file that isn't there: a 404 from its static handler, with no render and no log line
 * (a TCP connect alone succeeds even when the server is stuck, since the kernel accepts for it).
 * Nuxt answers with its own "Starting Nuxt" page while it builds, which doesn't reload itself
 * under the preview's path, so there (`page`) it is up only once the app's page answers.
 */
async function nextAnswers(timeoutMs = 10_000, page = openKind === "nuxt"): Promise<boolean> {
  try {
    const r = await vm.fetch(`http://localhost:${NEXT_PORT}/preview${page ? "/" : "/_next/static/v0id-ping.js"}`, { method: page ? "GET" : "HEAD", signal: AbortSignal.timeout(timeoutMs) });
    const body = await r.text().catch(() => "");
    return !(page && body.includes("<title>Starting Nuxt"));
  } catch {
    return false;
  }
}
/**
 * A TCP connect to next dev's port, no request (no render, no log line, no disk write):
 * "ok", "refused" (nothing listens), or "slow" (no word from the guest in time: it is busy,
 * a big compile on a slow device; that says nothing about next dev).
 */
async function nextListening(timeoutMs = 15_000): Promise<"ok" | "refused" | "slow"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const sock = await Promise.race([
      vm.connect(NEXT_PORT, { timeout: timeoutMs }),
      new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), timeoutMs + 1000); }),
    ]);
    void Promise.resolve((sock as { close(): unknown }).close()).catch(() => {});
    return "ok";
  } catch (e) {
    return (e as { code?: string })?.code === "ECONNREFUSED" || /ECONNREFUSED/.test(String((e as Error)?.message)) ? "refused" : "slow";
  } finally {
    clearTimeout(timer);
  }
}
/** Whether next dev's process is there. A guest too busy to say within 20 s counts as yes. */
async function nextProcessAlive(): Promise<boolean> {
  const r = await Promise.race([
    vm.exec("sh", ["-lc", isFrameworkKind(openKind) ? `pgrep -f '${FRAMEWORKS[openKind].process}' >/dev/null` : "pgrep -f 'next-serve[r]|lib/start-serve[r]' >/dev/null || pgrep -f 'bin/nex[t] dev' >/dev/null"]).then((x) => x.exitCode, () => 0),
    new Promise<number>((res) => setTimeout(() => res(0), 20_000)),
  ]);
  return r === 0;
}

/** node_modules missing or empty: a kind's first project (swapModules gives it none), installed before its dev server starts. */
async function noModules(): Promise<boolean> {
  const r = await vm.exec("sh", ["-c", `[ -n "$(ls -A ${APP_DIR}/node_modules 2>/dev/null)" ]`]).catch(() => null);
  return r?.exitCode === 1;
}
async function missingDeps(): Promise<string[]> {
  const r = await vm.exec("sh", ["-c", MISSING_DEPS], { cwd: devDirectory() }).catch(() => null);
  return r?.exitCode === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [];
}

/**
 * Installs what package.json lists: bun on a disk that has it (scripts/bake-disk.mjs puts it in
 * ~/.local/bin), pnpm on an older one. `command -v bun` can't tell them apart: unkernel's kw layer
 * puts a bun shim last on PATH that downloads bun on first use, which fails with the guest offline.
 */
export const INSTALL_COMMAND = "if [ -x \"$HOME/.local/bin/bun\" ] || ! command -v pnpm >/dev/null 2>&1; then bun install; else pnpm install --config.node-linker=hoisted --no-frozen-lockfile --prefer-offline --config.confirmModulesPurge=false --reporter=append-only; fi";

/**
 * Installs in the app: puts back what package.json lists and node_modules lacks. The registry is
 * reached over plain HTTP through the page (NET_ROUTES; bun through the disk's registry proxy).
 * One at a time.
 */
let installing: Promise<boolean> | null = null;
function installPackages(why: string): Promise<boolean> {
  return (installing ??= (async () => {
    bootNote(`installing packages (${why})`);
    const t0 = performance.now();
    // A framework's first install (all of its packages) can take minutes on the emulated CPU.
    const r = await exec(`(${INSTALL_COMMAND}) > /tmp/install.log 2>&1; c=$?; tail -15 /tmp/install.log; exit $c`, 900_000);
    const ok = r.code === 0 && !/ERR_PNPM|ERR!|^error:/m.test(r.output);
    bootNote(`installing packages ${ok ? "finished" : "failed"} in ${((performance.now() - t0) / 1000).toFixed(1)} s${ok ? "" : `: ${r.output.trim().split("\n").slice(-3).join(" ").slice(0, 300)}`}`);
    return ok;
  })().finally(() => { installing = null; }));
}

// The watchdog. It looks every 3 s while the tab is visible; after the repairs fail ("down") it
// tries again after 30 s, then 2 min, then 5 min, and after that only when asked
// (restartPreview, or nudgePreview after a file changes).
const RETRY_DOWN = [30_000, 120_000, 300_000];
let watching = false, restarting: Promise<number> | null = null;
let downRounds = 0, retryAt = Infinity;
/** Bare packages whose "Module not found" already led to an install, so one failure installs once. */
const installedFor = new Set<string>();
let logSeen = 0;
// Ticks in a row with the port answering and nothing new in the log. Past CALM_TICKS the watchdog
// looks every 10 s instead of 3; a file change (nudgePreview) or any trouble brings it back.
const CALM_TICKS = 10;
let calm = 0;

function watchNext() {
  if (watching) return;
  watching = true;
  // refused: connects refused in a row. lastAnswer: when next dev last answered an HTTP ping.
  let refused = 0, lastPing = 0, lastAnswer = performance.now(), failedPings = 0;
  let lastListening: "ok" | "refused" | "slow" = "ok";
  calm = 0;
  const tick = async () => {
    if (diskGone) return;
    try {
      if (!restarting && !installing && !nextPaused && document.visibilityState !== "hidden") {
        if (health === "down") {
          if (performance.now() >= retryAt) await restartPreview({ auto: true }).catch(() => {});
          refused = failedPings = 0;
          lastAnswer = performance.now();
        } else {
          // Restarted only for what says it is broken, never for slowness: a process that is gone
          // (looked at twice, 2 s apart), a port refused 3 times in a row, or a server that hasn't
          // answered a ping for 3 minutes. A busy guest (a cold compile) answers late, not never.
          // The port answering says the process is there; only a port that doesn't costs a pgrep
          // (each one a process on the emulated CPU).
          let listening = await nextListening();
          let gone = false;
          if (listening !== "ok") {
            gone = !(await nextProcessAlive());
            if (gone) { await new Promise((r) => setTimeout(r, 2000)); gone = !(await nextProcessAlive()); }
            if (gone) listening = "refused";
          }
          if (listening !== lastListening) bootNote(`watchdog: next dev's port is ${lastListening = listening}${gone ? " (its process is gone)" : ""}`);
          refused = gone ? 3 : listening === "refused" ? refused + 1 : 0;
          if (listening === "ok" && performance.now() - lastPing > 20_000) {
            lastPing = performance.now();
            if (await nextAnswers(20_000, false)) { lastAnswer = performance.now(); failedPings = 0; } else failedPings++;
          }
          const stuck = failedPings >= 3 && performance.now() - lastAnswer > 180_000;
          if (refused >= 3 || stuck) {
            const why = gone ? "gone" : stuck ? "stuck (no answer for 3 minutes)" : "not listening";
            refused = failedPings = 0;
            lastAnswer = performance.now();
            const trap = (await vm.exec("sh", ["-lc", "dmesg | grep -i 'unhandled trap' | tail -1; tail -3 /tmp/next.log"]).catch(() => ({ stdout: "" }))).stdout.trim();
            bootNote(`next dev is ${why}; restarting it${trap ? ` (${trap.replace(/\s+/g, " ").slice(0, 300)})` : ""}`);
            await restartPreview({ auto: true }).catch(() => {});
          } else if (listening === "ok") {
            if (await watchLog()) calm = 0; else calm++;
          }
          if (listening !== "ok") calm = 0;
        }
      }
    } catch (e) {
      bootNote(`watchdog: ${(e as Error).message}`);
    }
    setTimeout(() => void tick(), calm > CALM_TICKS ? 10_000 : 3000);
  };
  setTimeout(() => void tick(), 3000);
}

// Bun can crash (a SIGSEGV) in the process Turbopack runs PostCSS in. Turbopack keeps that failure
// as the stylesheet's result, so every page is a 500 until next dev starts again. Restarted at
// most three times in ten minutes: a project that crashes it every time keeps showing the error.
const CRASHED = "Node.js subprocess crashed";
let crashRestarts: number[] = [];
async function restartAfterCrash() {
  const now = performance.now();
  crashRestarts = crashRestarts.filter((t) => now - t < 600_000);
  if (crashRestarts.length >= 3) return;
  crashRestarts.push(now);
  bootNote("a process next dev compiles with crashed; restarting next dev");
  await restartPreview({ auto: true }).catch(() => {});
}

/**
 * A page that imports a package its package.json lists but node_modules lacks (a project
 * imported or switched in, a `pnpm add` cut short): next dev logs "Module not found: Can't
 * resolve 'x'". The watchdog installs it, then restarts next dev so Turbopack resolves again.
 */
/** Looks at what next dev logged since the last look; whether it logged anything. */
async function watchLog(): Promise<boolean> {
  const r = await vm.exec("sh", ["-c", `s=$(wc -c < /tmp/next.log); echo $s; [ "$s" -gt ${logSeen} ] 2>/dev/null && tail -c +$(( ${logSeen} + 1 )) /tmp/next.log | grep -oE "Can't resolve '[^']*'|${CRASHED}" | sort -u | tail -20`]);
  const [size, ...hits] = r.stdout.trim().split("\n");
  const n = Number(size);
  if (!Number.isFinite(n)) return false;
  const grew = n !== logSeen;
  logSeen = n < logSeen ? 0 : n; // a restart empties the log
  if (hits.includes(CRASHED)) { await restartAfterCrash(); return true; }
  const bare = new Set(hits.map((h) => /resolve '([^']+)'/.exec(h)?.[1] ?? "").filter((s) => s && !/^[./~#]|^@\//.test(s)).map((s) => s.split("/").slice(0, s.startsWith("@") ? 2 : 1).join("/")));
  const fresh = [...bare].filter((p) => !installedFor.has(p));
  if (!fresh.length) return grew;
  const missing = new Set(await missingDeps());
  const wanted = fresh.filter((p) => missing.has(p));
  for (const p of fresh) installedFor.add(p);
  if (!wanted.length) return grew; // not in package.json: the agent's to add
  setHealth("restarting", "Installing missing packages");
  const ok = await installPackages(`missing ${wanted.join(", ")}`);
  if (!ok) { setHealth("up"); return true; }
  await restartPreview({ auto: true, note: "Restarting the preview" }).catch(() => {});
  return true;
}

/** After a file changes: a preview that gave up tries again (the change may be the fix). */
export function nudgePreview() {
  calm = 0;
  if (health === "down" && !restarting) retryAt = Math.min(retryAt, performance.now() + 2000);
}

/**
 * Stops next dev (if it is still there) and starts it again; resolves with ms until it
 * answers. Each attempt repairs a little more: the first only restarts it (freeing its port
 * and lock), the second also clears Turbopack's cache, the third the whole .next and runs
 * `pnpm install`; packages missing from node_modules are installed as soon as they are seen.
 * Then it is "down". The factory's "Restart preview" calls it; the watchdog does too
 * (`auto`), and after the third time down it waits to be asked.
 */
/** Whether next dev is being restarted now (a load before it answers gets the bridge's "down" page). */
export const previewRestarting = () => restarting !== null;
export function restartPreview(opts: { auto?: boolean; note?: string } = {}): Promise<number> {
  if (!opts.auto) downRounds = 0;
  frozen = false; // the restart kills the stopped processes; the new ones run
  return (restarting ??= (async () => {
    const t0 = performance.now();
    for (const attempt of [1, 2, 3] as const) {
      const missing = attempt === 1 && !(await noModules()) ? [] : await missingDeps();
      const note = missing.length ? "Installing missing packages" : attempt === 1 ? opts.note ?? "Restarting the preview" : attempt === 2 ? "Clearing the build cache" : "Repairing the app's packages";
      setHealth("restarting", note);
      if (attempt > 1) await new Promise((r) => setTimeout(r, attempt === 2 ? 1000 : 3000));
      await vm.exec("sh", ["-lc", NEXT_STOP]);
      if (attempt === 2) await vm.exec("sh", ["-lc", `rm -rf ${shQuote(`${devDirectory()}/.next/cache`)} ${shQuote(`${devDirectory()}/.next/dev/cache`)}`]);
      if (attempt === 3) await vm.exec("sh", ["-lc", `rm -rf ${shQuote(`${devDirectory()}/.next`)}`]);
      if (missing.length || attempt === 3) await installPackages(missing.length ? `missing ${missing.join(", ")}` : "next dev keeps failing");
      await vm.exec("sh", ["-lc", devStart()]);
      const got = await waitUp(180_000);
      if (got === "up") {
        const ms = Math.round(performance.now() - t0);
        bootNote(`next dev restarted (attempt ${attempt}); it answered after ${(ms / 1000).toFixed(1)} s`);
        downRounds = 0;
        retryAt = Infinity;
        setHealth("up");
        return ms;
      }
      const tail = got === "exited" ? (await nextLog().catch(() => "")).trim().split("\n").slice(-3).join(" ").slice(0, 300) : "";
      bootNote(`next dev ${got === "exited" ? "exited" : "did not answer"} on attempt ${attempt}${tail ? `: ${tail}` : ""}`);
    }
    const wait = RETRY_DOWN[downRounds++];
    retryAt = wait === undefined ? Infinity : performance.now() + wait;
    setHealth("down", wait === undefined ? undefined : `Trying again in ${wait < 60_000 ? `${wait / 1000} s` : `${wait / 60_000} min`}`);
    bootNote(`next dev did not come back${wait === undefined ? "" : `; trying again in ${Math.round(wait / 1000)} s`}`);
    throw new Error("next dev keeps exiting (see /tmp/next.log in the Linux tab)");
  })().finally(() => { restarting = null; }));
}

/** True when the open project's files differ from the baked starter's (node_modules, .next and git's files aside). */
export async function projectTouched(): Promise<boolean> {
  if (isFrameworkKind(openKind)) return frameworkTouched(openKind);
  // BusyBox diff has no -x: compare the two trees' checksum lists instead.
  const r = await vm.exec("sh", ["-lc", `test -d ~/.factory/starter || exit 0
h() { cd "$1" && find . \\( ${PRUNE_NAMES} \\) -prune -o -type f ! -name next-env.d.ts ! -path ./.gitignore -print | sort | xargs -r md5sum; }
[ "$(h ~/.factory/starter)" = "$(h ${APP_DIR})" ] && exit 1 || exit 0`]);
  return r.exitCode === 0;
}

/** Files a dev server or package manager writes into a project on its own: never a change. */
const GENERATED = /^(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|[\w-]+-env\.d\.ts)$/;

/**
 * A framework project (src/frameworks.ts) against its kind's starter, made with the project's
 * name: the same files with the same text, besides caches and lockfiles. A renamed project
 * counts as touched, which only means the preview shows its page instead of the examples.
 */
async function frameworkTouched(kind: keyof typeof FRAMEWORKS): Promise<boolean> {
  const meta = openId ? (await projects.readList()).find((p) => p.id === openId) : undefined;
  if (!meta || meta.workdir) return true;
  const { STARTERS } = await import("./frameworkFiles");
  const want = STARTERS[kind](meta.name.trim() || "My app");
  const prune = ["node_modules", ".git", ...FRAMEWORKS[kind].caches].map((c) => `-path ./${c}`).join(" -o ");
  const list = await vm.exec("sh", ["-lc", `cd ${APP_DIR} && find . \\( ${prune} \\) -prune -o -type f -print | sed 's|^\\./||'`]);
  if (list.exitCode !== 0) return true;
  const have = list.stdout.split("\n").filter((f) => f && !GENERATED.test(f)).sort();
  const paths = Object.keys(want).sort();
  if (have.length !== paths.length || have.some((f, i) => f !== paths[i])) return true;
  // Each file's text, after a marker line, in one exec (starters are a few KB).
  const mark = (f: string) => `\n<<${f}>>\n`;
  const r = await vm.exec("sh", ["-lc", `cd ${APP_DIR} && for f in ${paths.map((f) => `'${f}'`).join(" ")}; do printf '\\n<<%s>>\\n' "$f"; cat "$f"; done`]);
  return r.exitCode !== 0 || r.stdout !== paths.map((f) => mark(f) + want[f]).join("");
}

/** next dev's log so far. */
export async function nextLog(): Promise<string> {
  const r = await vm.exec("cat", ["/tmp/next.log"]);
  return r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

/** An HTTP request to the guest's next dev (path includes /preview). */
export async function fetchApp(path: string, init?: RequestInit): Promise<Response> {
  await thaw();
  return vm.fetch(`http://localhost:${NEXT_PORT}${path}`, init);
}

/** A TCP stream to a port on the guest's loopback, over vsock (for WebSockets). */
export async function connectApp(port = NEXT_PORT) {
  await thaw();
  return vm.connect(port);
}

/** An interactive login shell in the app directory, on its own pty (for the Linux tab). */
export async function spawnShell({ cols = 100, rows = 30, cwd = APP_DIR }: { cols?: number; rows?: number; cwd?: string } = {}) {
  await thaw();
  const pty = await vm.spawn(undefined, undefined, { cols, rows, cwd });
  return {
    output: pty.output,
    /** The shell's working directory now (the Linux tab keeps it for the next visit). */
    cwd: () => vm.exec("readlink", [`/proc/${pty.pid}/cwd`]).then((r) => r.stdout.trim() || null, () => null),
    write: (data: string | Uint8Array) => { saveSoon(); void thaw(); void pty.write(data); },
    resize: (c: number, r: number) => pty.resize(c, r),
    close: () => void pty.close(),
    ended: pty.ended,
  };
}

/**
 * One program on its own pty, through a login shell (so it gets the guest's proxy and CA), with
 * extra environment that is never written to the disk (src/harness/launch.ts).
 */
export async function spawnProgram(file: string, args: string[], { cols = 100, rows = 30, cwd = APP_DIR, env }: { cols?: number; rows?: number; cwd?: string; env?: Record<string, string> } = {}) {
  await thaw();
  const pty = await vm.spawn("sh", ["-lc", 'exec "$0" "$@"', file, ...args], { cols, rows, cwd, env });
  return {
    output: pty.output,
    // Keys don't hurry the save loop (saveSoon): that would run its `find` every 3 s while
    // someone types, on the CPU the program needs. Files the program writes are found anyway.
    write: (data: string | Uint8Array) => { void thaw(); void pty.write(data); },
    resize: (c: number, r: number) => pty.resize(c, r),
    close: () => void pty.close(),
    ended: pty.ended,
  };
}

/**
 * next dev's log as it grows (`tail -F` on a pty), for the Linux tab's Dev server pane: the
 * last 2000 lines first, then each line as it is written. The file is made first if next dev
 * hasn't started yet, so tail follows it from its first byte (a file that appears later is
 * picked up at its end).
 */
export async function followNextLog({ cols = 100, rows = 30 }: { cols?: number; rows?: number } = {}) {
  const pty = await vm.spawn("sh", ["-c", "touch /tmp/next.log; exec tail -n 2000 -F /tmp/next.log"], { cols, rows, cwd: APP_DIR });
  return { output: pty.output, resize: (c: number, r: number) => pty.resize(c, r), close: () => void pty.close() };
}

/** A program in the guest with bytes in and out (imports, exports, GitHub setup); cwd defaults to the app. */
export async function guestExec(cmd: string, args: string[], opts: { input?: Uint8Array | string; cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {}) {
  await thaw();
  const r = await vm.exec(cmd, args, { cwd: opts.cwd ?? APP_DIR, input: opts.input, env: opts.env, encoding: "buffer", timeout: opts.timeoutMs ?? 600_000, maxBuffer: 512 * 2 ** 20 } as Parameters<VM["exec"]>[2]);
  syncSoon();
  return r as unknown as { stdout: Uint8Array; stderr: Uint8Array; exitCode: number | null };
}

/** Adds a host command: a program in the guest named `name` that this page answers (unkernel's addCommand). */
export const addHostCommand = (name: string, handler: HostCommand) => (vm as unknown as { addCommand(n: string, h: HostCommand): Promise<void> }).addCommand(name, handler);

/** True once bootLinux() has finished. */
export const linuxBooted = () => vm !== undefined;

/**
 * The app's files back to the baked starter's (/clear), keeping node_modules and Turbopack's
 * cache (so next dev stays up and warm; it hot-reloads the change) and the project's own git
 * history (.git), where the version from before the reset is kept.
 */
export async function resetDisk() {
  const r = await vm.exec("sh", ["-lc", `test -d ~/.factory/starter || exit 3
cd ${APP_DIR} && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next ! -name .git -exec rm -rf {} + && cp -a ~/.factory/starter/. ${APP_DIR}/`]);
  if (r.exitCode === 3) throw new Error("This disk has no starter copy (bake it again with scripts/bake-disk.mjs).");
  if (r.exitCode !== 0) throw new Error(`reset failed: ${r.stderr}`);
  // Keep the factory's own next.config (bootLinux writes it when it differs).
  if ((await readFile("next.config.mjs")) !== NEXT_CONFIG) await writeFile("next.config.mjs", NEXT_CONFIG);
}

// --- projects ----------------------------------------------------------------------
// A project's files live outside the disk (src/projects.ts: a tar in OPFS, the list in
// IndexedDB). This disk holds the one this tab has open, in ${APP_DIR}; node_modules and
// Turbopack's cache stay on the disk, shared by whatever project is open on it. Opening another
// project saves this one's files and puts the other's in their place; next dev keeps running and
// hot-reloads the change. ~/.factory/current and ~/.factory/rev say which project the disk holds
// and which save of it (its `rev`), so a disk that is behind the saved files is never saved over
// them (the project was opened and changed in another tab since).

export type Project = { id: string; name: string; createdAt: number; updatedAt: number; current: boolean; elsewhere: boolean; kind?: projects.ProjectKind; workdir?: string; wp?: projects.ProjectMeta["wp"]; memoryMiB?: projects.ProjectMeta["memoryMiB"]; linux?: projects.ProjectMeta["linux"]; folder?: string };

// A WordPress project (src/wp/) is a site's code, previewed by the WordPress host rather than
// next dev: while one is open next dev is stopped and its watchdog rests, and the factory's
// next.config is not written into it.
let openKind: projects.ProjectKind = "next";
let openWorkdir = "";
const safeWorkdir = (value?: string) => {
  const dir = value?.replace(/^\/+|\/+$/g, "") ?? "";
  return dir && !dir.includes("\u0000") && dir.split("/").every((p) => p && p !== "." && p !== "..") ? dir : "";
};
const devDirectory = () => openWorkdir ? `${APP_DIR}/${openWorkdir}` : APP_DIR;
/** The selected app package in an imported monorepo, or empty at the repository root. */
export const devWorkdir = () => openWorkdir;
const shQuote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
let nextPaused = false;
/** Whether next dev is stopped for a WordPress project. */
export const nextIsPaused = () => nextPaused;
/** The open project's kind ("next" for the disk's own starter and anything imported). */
export const devKind = () => openKind;
async function applyKind() {
  const before = devDirectory();
  const meta = openId ? (await projects.readList()).find((p) => p.id === openId) : sharedMeta ?? undefined;
  openKind = meta?.kind ?? "next";
  openWorkdir = safeWorkdir(meta?.workdir);
  const moved = before !== devDirectory();
  const pause = openKind === "wordpress";
  const wasPaused = nextPaused;
  nextPaused = pause;
  if (pause) {
    if (!wasPaused) await vm.exec("sh", ["-lc", NEXT_STOP]).catch(() => {});
    return;
  }
  const swapped = await swapModules(openKind).catch((e) => { bootNote(`could not switch node_modules: ${(e as Error).message}`); return false; });
  // A dev server that ran this visit restarts for the project now open (installing what it lacks).
  await keepConfig();
  if ((swapped || wasPaused || moved) && nextUp) void restartPreview({ auto: true, note: swapped ? "Starting this project's dev server" : moved ? "Starting the workspace app" : undefined }).catch(() => {});
}

/**
 * Each kind keeps its own node_modules (~/.factory/nm/<kind>), moved into the app when a
 * project of that kind opens: a rename on the same disk, instant. A kind's first project
 * starts with none; the dev server's restart installs what package.json lists.
 */
async function swapModules(kind: projects.ProjectKind): Promise<boolean> {
  const have = (await sh(`cat ~/.factory/nm-kind 2>/dev/null; true`)) || "next";
  if (have === kind) return false;
  await vm.exec("sh", ["-lc", NEXT_STOP]).catch(() => {});
  await sh(`mkdir -p ~/.factory/nm && cd ${APP_DIR} && rm -rf ~/.factory/nm/${have} && { [ -e node_modules ] && mv node_modules ~/.factory/nm/${have} || true; } && { [ -d ~/.factory/nm/${kind} ] && mv ~/.factory/nm/${kind} node_modules || mkdir node_modules; } && echo ${kind} > ~/.factory/nm-kind`);
  bootNote(`node_modules: ${have} → ${kind}`);
  return true;
}

/** A project open in another tab of this browser: it can't be opened here too. */
export class ProjectOpenElsewhereError extends Error {
  constructor() { super("That project is open in another tab of this browser."); this.name = "ProjectOpenElsewhereError"; }
}

const OWN_FILES = `find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next`;
/** What the frameworks build for themselves: never saved with a project. */
const FRAMEWORK_CACHES = [...new Set(Object.values(FRAMEWORKS).flatMap((f) => f.caches))].filter((c) => c !== "build").flatMap((c) => [`--exclude=./${c}`, `--exclude='*/${c}'`]).join(" ");
const PRUNE_NAMES = ["node_modules", ".next", ".git", ".turbo", ...new Set(Object.values(FRAMEWORKS).flatMap((f) => f.caches))].filter((c) => c !== "build").map((c) => `-name '${c}'`).join(" -o ");
async function sh(script: string, input?: Uint8Array) {
  const r = await vm.exec("sh", ["-c", script], input ? { input } : undefined);
  if (r.exitCode !== 0) throw new Error(r.stderr.trim() || `failed: ${script.slice(0, 60)}`);
  return r.stdout.trim();
}
/** The app's own files as a tar. */
async function packApp(): Promise<Uint8Array> {
  await vm.exec("sync");
  const r = await vm.exec("sh", ["-c", `cd ${APP_DIR} && tar cf - --exclude=./node_modules --exclude='*/node_modules' --exclude=./.next --exclude='*/.next' ${FRAMEWORK_CACHES} --exclude='./.env*.local' --exclude='*/.env*.local' .`], { encoding: "buffer", maxBuffer: 512 * 2 ** 20 } as Parameters<VM["exec"]>[2]) as unknown as { stdout: Uint8Array; stderr: Uint8Array; exitCode: number };
  if (r.exitCode !== 0) throw new Error(`could not read the project's files: ${decoder.decode(r.stderr).trim()}`);
  return r.stdout;
}
/** Replaces the app's own files with `tar` (null: the starter's), and records which project and save it is. */
async function unpackApp(id: string, rev: number, tar: Uint8Array | null) {
  await sh(`mkdir -p ~/.factory && ${tar ? "cat" : "tar cf - -C ~/.factory/starter ."} > ~/.factory/incoming.tar`, tar ?? undefined);
  await sh(`set -- ~/.factory/incoming.tar; cd ${APP_DIR} && ${SWAP_FILES}`);
  await sh(`mkdir -p ~/.factory && echo ${id} > ~/.factory/current && echo ${rev} > ~/.factory/rev && touch ~/.factory/saved`);
  syncSoon();
}
async function diskHolds(): Promise<{ id: string | null; rev: number }> {
  return parseHolds(await sh(HOLDS));
}

let openId: string | null = null;
const saves = oneAtATime(async () => {
  const id = openId;
  if (!id || diskGone) return;
  // Marked before the files are read: one written while they're packed is newer, so the next look finds it.
  await sh(markLooked("~/.factory/saving"));
  const tar = await packApp();
  const rev = Date.now();
  await projects.saveFiles(id, tar);
  await projects.updateList((list) => { const p = list.find((x) => x.id === id); if (p) { p.rev = rev; p.updatedAt = rev; } });
  await sh(`echo ${rev} > ~/.factory/rev && mv ~/.factory/saving ~/.factory/saved`);
});
/** Saves the open project's files now (one save at a time; a second call waits for it). */
export const saveOpen = () => saves.run();
/** Nothing is open from here on. A save the loop had begun ends first, so it never reads the next project's files. */
async function letGo() {
  openId = null;
  await saves.settled();
}
/** Whether the app's files changed since the last save (the agent's shell commands write too). */
async function changedSinceSave() {
  const r = await vm.exec("sh", ["-c", `cd ${APP_DIR} && find . \\( ${PRUNE_NAMES} \\) -prune -o -newer ~/.factory/saved -print 2>/dev/null | head -1`]);
  return r.stdout.trim() !== "";
}
// Each look is a process on the emulated CPU, so a quiet project is looked at less often: every
// 3 s after something wrote (syncSoon, a key in a terminal), easing to every 15 s.
const SAVE_EVERY = [3000, 3000, 6000, 10_000, 15_000];
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saveCalm = 0;
let saveError = ""; // the last failure noted, so a full disk isn't a line every few seconds
let saveLoop: (() => void) | null = null;
/** Something may have written to the project: look again soon. */
function saveSoon() {
  if (saveCalm === 0) return;
  saveCalm = 0;
  if (saveLoop) { clearTimeout(saveTimer); saveTimer = setTimeout(saveLoop, SAVE_EVERY[0]); }
}
// Told when the save loop finds the project's files changed, whoever wrote them (a shell, fx, git).
const filesListeners = new Set<() => void>();
export function onFilesChanged(l: () => void) { filesListeners.add(l); return () => void filesListeners.delete(l); }
/** Saves the open project whenever its files changed: every few seconds (a quick `find`), and as the tab is hidden or closed. */
function keepSaving() {
  clearTimeout(saveTimer);
  const check = async () => {
    if (!openId || diskGone || saves.busy) return;
    const changed = await changedSinceSave().catch(() => false);
    saveCalm = changed ? 0 : saveCalm + 1;
    if (changed) {
      await saveOpen().then(() => { saveError = ""; }, (e) => {
        const why = (e as Error).message;
        if (why !== saveError) bootNote(`could not save the project: ${why}`);
        saveError = why;
      });
      for (const l of filesListeners) l();
    }
  };
  saveLoop = () => void check().finally(() => {
    if (diskGone) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveLoop!, SAVE_EVERY[Math.min(saveCalm, SAVE_EVERY.length - 1)]);
  });
  saveTimer = setTimeout(saveLoop, SAVE_EVERY[0]);
  // Closing a tab hides it first: a save started then usually finishes (a project's files are small).
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void check(); });
  addEventListener("pagehide", () => void check());
}

/** Puts project `id`'s files on this disk, first saving the disk's own project if it has edits the saved files don't. */
async function bringIn(id: string) {
  const list = await projects.readList();
  const want = list.find((p) => p.id === id);
  if (!want) throw new Error(`no project ${id}`);
  const disk = await diskHolds();
  const onDisk = disk.id ? list.find((p) => p.id === disk.id) : undefined;
  // The disk's copy is current (nothing saved it elsewhere since): keep it, or save it before it goes.
  const diskCurrent = !!onDisk && (onDisk.rev === 0 || disk.rev === onDisk.rev);
  if (disk.id === id && diskCurrent) { openId = id; await saveOpen(); return; }
  if (onDisk && diskCurrent && disk.id !== id && !(await projects.openElsewhere()).has(onDisk.id)) {
    openId = onDisk.id;
    await saveOpen().catch((e) => bootNote(`could not save ${onDisk.name} before switching: ${(e as Error).message}`));
  }
  openId = null;
  const tar = await projects.loadFiles(id, want.rev);
  // A disk no project has used holds the starter already, and its dev server is up with it.
  if (!tar && !disk.id) await sh(`mkdir -p ~/.factory && echo ${id} > ~/.factory/current`);
  else {
    bootNote(`project ${id}: using its saved files (save ${want.rev}; this disk holds ${disk.id ?? "none"}, save ${disk.rev})`);
    await unpackApp(id, want.rev, tar);
  }
  openId = id;
  if (!tar) await saveOpen();
}

/**
 * Projects from before they were kept outside the disk: the disk's list (~/.factory/projects.json),
 * the open one in ${APP_DIR} and the others parked in ~/projects/<id>. Each one's files are saved
 * and it joins the list. Once per disk (~/.factory/migrated); the old copies stay on the disk.
 */
async function migrateFromDisk() {
  const old = await sh(`[ -f ~/.factory/projects.json ] && [ ! -f ~/.factory/migrated ] && cat ~/.factory/projects.json; true`);
  if (!old) return;
  let metas: { id: string; name: string; createdAt: number; updatedAt: number }[] = [];
  try { metas = JSON.parse(old); } catch {}
  const cur = (await sh(`cat ~/.factory/current 2>/dev/null; true`)) || "p1";
  const known = new Set((await projects.readList()).map((p) => p.id));
  const now = Date.now();
  for (const m of metas) {
    if (known.has(m.id)) continue;
    let tar: Uint8Array | null = null;
    if (m.id === cur) tar = await packApp();
    else {
      const r = await vm.exec("sh", ["-c", `[ -d ~/projects/${m.id} ] || exit 3; cd ~/projects/${m.id} && tar cf - .`], { encoding: "buffer", maxBuffer: 512 * 2 ** 20 } as Parameters<VM["exec"]>[2]) as unknown as { stdout: Uint8Array; exitCode: number };
      if (r.exitCode === 0) tar = r.stdout;
    }
    if (tar) await projects.saveFiles(m.id, tar);
    await projects.updateList((list) => { if (!list.some((p) => p.id === m.id)) list.push({ ...m, rev: tar ? now : 0 }); });
  }
  await sh(`echo ${now} > ~/.factory/rev && touch ~/.factory/saved ~/.factory/migrated`);
  bootNote(`moved ${metas.length} project${metas.length === 1 ? "" : "s"} off the disk into this browser's project storage`);
}

/**
 * The project this tab opens: its own from before a reload, else the one opened last, else
 * the newest. Open in another tab: a new project instead (a project is never open in two tabs).
 */
async function openAtBoot(status: Status) {
  await migrateFromDisk();
  let list = await projects.readList();
  if (!list.length) {
    // The first project: whatever this disk holds (the starter on a new disk).
    const id = (await diskHolds()).id ?? "p1";
    const now = Date.now();
    await projects.updateList((l) => { if (!l.some((p) => p.id === id)) l.push({ id, name: "My app", createdAt: now, updatedAt: now, rev: 0 }); });
    list = await projects.readList();
  }
  const session = projects.sessionProject();
  const asked = urlProject();
  let last: string | null = null;
  try { last = JSON.parse(localStorage.getItem("factory.ui.project") ?? "null"); } catch {}
  const newest = [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id;
  const wanted = [asked, session, last, newest].find((id) => id && list.some((p) => p.id === id)) ?? null;
  let id: string | null = null;
  if (wanted) {
    // A reload: the page it replaces lets go of the project in a moment.
    if (await projects.hold(wanted, wanted === session ? 4000 : 0)) id = wanted;
    else bootNote(`“${list.find((p) => p.id === wanted)?.name}” is open in another tab: starting a new project here`);
  }
  if (!id) {
    status("booting", "project");
    id = projects.newId();
    const now = Date.now();
    const nid = id;
    const name = projectName(list.map((p) => p.name));
    await projects.updateList((l) => { l.push({ id: nid, name, createdAt: now, updatedAt: now, rev: 0 }); });
    await projects.hold(id);
  }
  await bringIn(id);
  await applyKind();
  keepSaving();
}

async function keepConfig() {
  if (openKind !== "next") return;
  // createProject opens the empty starter before an import writes a workspace's files.
  if (openWorkdir && (await vm.exec("test", ["-d", devDirectory()])).exitCode !== 0) return;
  const path = `${openWorkdir ? `${openWorkdir}/` : ""}next.config.mjs`;
  if ((await readFile(path)) !== NEXT_CONFIG) await writeFile(path, NEXT_CONFIG);
}
/** Puts the factory's next.config.mjs back if the project's differs (the preview needs its basePath). */
export async function ensureNextConfig() { await keepConfig(); }

/** Every project, the one open here marked current and the ones open in other tabs marked elsewhere, most recently changed first. */
export async function listProjects(): Promise<Project[]> {
  const [list, elsewhere] = await Promise.all([projects.readList(), projects.openElsewhere()]);
  return list.map(({ rev: _rev, ...p }) => ({ ...p, current: p.id === openId, elsewhere: elsewhere.has(p.id) })).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Takes project `id` for this tab and puts its files on the disk; the one open before is saved and let go. */
async function openHere(id: string) {
  await diskReady.promise;
  if (id === openId) return;
  if (openId) await saveOpen();
  const before = openId;
  if (!(await projects.hold(id))) throw new ProjectOpenElsewhereError();
  // Read before the open one is let go: if it can't be, that one stays open.
  const want = (await projects.readList()).find((p) => p.id === id);
  let tar: Uint8Array | null;
  try {
    if (!want) throw new Error(`no project ${id}`);
    tar = await projects.loadFiles(id, want.rev);
  } catch (e) {
    if (before) await projects.hold(before);
    throw e;
  }
  await letGo();
  await unpackApp(id, want.rev, tar);
  openId = id;
  await applyKind();
}

/**
 * A new project, opened: from the starter app, or (`tar`) from the files given, of `kind`
 * (a WordPress project's settings in `wp`).
 */
export async function createProject(name: string, opts: { kind?: projects.ProjectKind; workdir?: string; wp?: projects.ProjectMeta["wp"]; tar?: Uint8Array } = {}): Promise<Project> {
  const now = Date.now();
  const id = projects.newId();
  const workdir = opts.workdir?.replace(/^\/+|\/+$/g, "");
  if (workdir && (workdir.split("/").some((p) => !p || p === "." || p === "..") || workdir.includes("\u0000"))) throw new Error("Invalid workspace directory.");
  const p: projects.ProjectMeta = { id, name: name.trim() || "Untitled", createdAt: now, updatedAt: now, rev: opts.tar ? now : 0, ...(opts.kind ? { kind: opts.kind } : {}), ...(workdir ? { workdir } : {}), ...(opts.wp ? { wp: opts.wp } : {}) };
  if (opts.tar) await projects.saveFiles(id, opts.tar);
  await projects.updateList((list) => { list.push(p); });
  await openHere(id);
  await saveOpen();
  return { id, name: p.name, createdAt: now, updatedAt: now, current: true, elsewhere: false, kind: p.kind, workdir: p.workdir, wp: p.wp };
}

/** Opens a project here (the open one is saved first). Open in another tab: ProjectOpenElsewhereError. */
export async function switchProject(id: string) {
  await openHere(id);
}

export async function renameProject(id: string, name: string) {
  await projects.updateList((list) => { const p = list.find((x) => x.id === id); if (p) p.name = name.trim() || p.name; });
}

/** Deletes a project that no tab has open: its files and its place in the list. */
export async function deleteProject(id: string) {
  if (id === openId) throw new Error("cannot delete the open project");
  if ((await projects.openElsewhere()).has(id)) throw new ProjectOpenElsewhereError();
  await projects.updateList((list) => { const i = list.findIndex((p) => p.id === id); if (i >= 0) list.splice(i, 1); });
  await projects.dropFiles(id);
}

/** The open project changed (the agent or the editor wrote): save its files. */
export async function touchProject() {
  await saveOpen();
}

/** The project open in this tab. */
export const openProjectId = () => openId;

/**
 * Another tab asked for the open project (src/ui/projectMove.ts): its files are saved, nothing here
 * saves it from now on, and its lock goes, so that tab can open it. The disk keeps this tab's
 * copy until another project opens here. Returns the project's id, or null if none was open.
 */
export async function giveProjectAway(): Promise<string | null> {
  const id = openId;
  if (!id) return null;
  await saveOpen();
  await letGo();
  projects.release();
  // Nothing is open here now: stop next dev, so it doesn't keep compiling the copy left behind.
  // The next project opened here starts it again (applyKind).
  if (!nextPaused) {
    nextPaused = true;
    await vm.exec("sh", ["-lc", NEXT_STOP]).catch(() => {});
  }
  return id;
}

// --- a shared session's project (src/collab/session.ts) ------------------------------------------
/** The project this tab had open before it joined someone's session: it comes back when they leave. */
let beforeShared: string | null = null;
/** What kind of project the session's is, as its owner says: it has no entry in this browser's list. */
type SharedMeta = Pick<projects.ProjectMeta, "kind" | "workdir">;
let sharedMeta: SharedMeta | null = null;

/**
 * Puts someone else's shared project on this disk, apart from this browser's own: the open
 * project is saved first and set aside, and nothing here saves the session's files or lists it
 * (openId stays null) until closeShared.
 */
export async function openShared(files: [string, string][], meta: SharedMeta, progress: (n: number, total: number) => void) {
  if (openId) await saveOpen();
  beforeShared = openId ?? beforeShared;
  await letGo();
  await sh(`cd ${APP_DIR} && ${OWN_FILES} -exec rm -rf {} + ; mkdir -p ~/.factory && echo shared > ~/.factory/current && echo 0 > ~/.factory/rev`);
  let n = 0;
  for (const [path, text] of files) {
    await writeFile(path, text);
    progress(++n, files.length);
  }
  sharedMeta = meta;
  await applyKind();
}

/**
 * Leaves a shared project: kept as a new project of this browser's named `copyName`, or closed,
 * with the project from before coming back. Returns the id of the project now open.
 */
export async function closeShared(copyName: string | null): Promise<string> {
  const back = beforeShared, was = sharedMeta;
  beforeShared = sharedMeta = null;
  if (copyName) {
    const now = Date.now();
    const id = projects.newId();
    await projects.updateList((list) => { list.push({ id, name: copyName, createdAt: now, updatedAt: now, rev: 0, ...(was?.kind ? { kind: was.kind } : {}), ...(was?.workdir ? { workdir: was.workdir } : {}) }); });
    await projects.hold(id);
    await sh(`mkdir -p ~/.factory && echo ${id} > ~/.factory/current`);
    openId = id;
    await saveOpen();
    return id;
  }
  if (back && (await projects.readList()).some((p) => p.id === back)) {
    try { await openHere(back); return back; } catch (e) { if (!(e instanceof ProjectOpenElsewhereError)) throw e; }
  }
  return (await createProject("My app")).id;
}
