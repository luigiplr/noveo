// Linux in this tab: unkernel (a real Linux kernel compiled to WebAssembly, with an
// emulated aarch64 user space) booted from two images served next to the page:
// Alpine (read-only) and a baked data disk with Node.js and the starter Next.js app,
// node_modules included (scripts/bake-disk.mjs). The tab's writes to the data disk are
// kept in IndexedDB, so the app survives a reload. Nothing here uses the network:
// the panel reaches `next dev --turbopack` in the guest over vsock (vm.fetch).
import type { createKernel } from "unkernel/web";
import { guestWebSocket } from "./guestws";
import { dataUrl, dropSnapshot, findRestore, keepSnapshotFresh, loadUnkernel, saveSnapshot, storeName, type DiskManifest, type Restore } from "./snapshot";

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
 * `pnpm add` works: the disk's ~/.npmrc names http://registry.npmjs.org/.
 */
const NET_ROUTES: Record<string, string> = { "registry.npmjs.org": "https://registry.npmjs.org" };

type VM = Awaited<ReturnType<typeof createKernel>>;
let vm: VM;
const decoder = new TextDecoder();
/** The baked disk this boot uses (public/unk/disk.json). */
let disk: DiskManifest | undefined;
/** Where this boot's machine came from: a snapshot (the tab's own or the bake's), or null for a cold boot. */
let restored: "tab" | "bake" | null = null;
/** Guest calls in flight (exec, fetch): a snapshot waits until there are none. */
let inflight = 0;

// The boot log: unkernel's boot stages, its own log lines and the kernel console, with
// times since the boot started. The UI shows it (bootLog() / onBootLog()).
const bootLines: string[] = [];
const bootListeners = new Set<(line: string) => void>();
let bootT0 = performance.now();
let consoleTail = "";
function bootNote(line: string) {
  const text = `[${((performance.now() - bootT0) / 1000).toFixed(3).padStart(8)}] ${line}`;
  bootLines.push(text);
  if (bootLines.length > 2000) bootLines.splice(0, bootLines.length - 2000);
  for (const l of bootListeners) l(text);
}
/** Every boot log line so far. */
export const bootLog = () => bootLines.slice();
// For scripts driving the page (timings): the same log, whatever module instance they reach.
if (typeof window !== "undefined") Object.assign(window, { __bootLog: bootLog, __nextLog: () => nextLog(), __guest: (cmd: string, ms?: number) => exec(cmd, ms), __recover: () => ({ saveProjects, repairDisk, resetLinux, useDiskHere }), __snapshotNow: () => (disk ? saveSnapshot(vm, disk, NEXT_PORT) : Promise.reject(new Error("not booted"))) });
/** Calls `listener` with each new boot log line; returns the unsubscribe. */
export function onBootLog(listener: (line: string) => void) {
  bootListeners.add(listener);
  return () => bootListeners.delete(listener);
}
const downloadMark = new Map<string, number>();
function describeProgress(p: any): string | null {
  if ("loaded" in p && "total" in p) {
    // A line per quarter of each download, not one per chunk.
    const what = String(p.what ?? "download");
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
    default: return `${p.stage}: ${JSON.stringify({ ...p, stage: undefined })}`;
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

/** saveProjects, then resetLinux; the next boot puts the projects back (restoreRescue). */
export async function repairDisk(): Promise<never> {
  await saveProjects();
  return resetLinux();
}

/** After a reset: the saved projects go back into the fresh disk, then the copy is dropped. */
async function restoreRescue() {
  let file: File;
  const root = await navigator.storage.getDirectory().catch(() => null);
  try { file = await (await root!.getFileHandle(RESCUE)).getFile(); } catch { return; }
  const r = await vm.exec("sh", ["-lc", `cd ~ && rm -rf app.rescued && mkdir app.rescued && tar xzf - -C app.rescued && for d in app projects .factory; do [ -e app.rescued/$d ] || continue; if [ $d = app ]; then (cd app.rescued/app && tar cf - .) | (cd ~/app && tar xf -); else rm -rf ~/$d && mv app.rescued/$d ~/$d; fi; done && rm -rf app.rescued && sync`], { input: new Uint8Array(await file.arrayBuffer()) });
  if (r.exitCode !== 0) { bootNote(`the saved projects could not be put back: ${r.stderr.trim()}`); return; }
  await root!.removeEntry(RESCUE).catch(() => {});
  bootNote("put the projects saved off the damaged disk back");
}

/** Thrown when another tab of this browser runs Linux on the same disk. */
export class DiskInUseError extends Error {
  constructor() {
    super("Linux is already running in another tab of this browser. Close that tab, then reload this one: two tabs on one disk would corrupt it.");
    this.name = "DiskInUseError";
  }
}
// Another tab can ask for the disk ("Use it here"): the holder syncs, stops its kernel and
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
  const release = releaseLock;
  releaseLock = null;
  release();
  for (const l of releasedListeners) l();
});
let lockName = "";
/** This page gave its disk away: its kernel is stopped and nothing should run there. */
let diskGone = false;

/**
 * "Use it here": asks the tab that holds the disk to let go of it, waits (at most 20 s) until
 * it has, and reloads this page, which then boots with it.
 */
export async function useDiskHere(): Promise<void> {
  const name = lockName || (disk ? `v0id-disk-${disk.version}` : "");
  if (!name || !navigator.locks) { location.reload(); return; }
  diskChannel?.postMessage({ type: "release-request", name });
  const free = await new Promise<boolean>((resolve) => {
    navigator.locks.request(name, { signal: AbortSignal.timeout(20_000) }, () => resolve(true)).catch(() => resolve(false));
  });
  if (!free) throw new Error("The other tab did not let go of the disk. Close it, then reload this one.");
  location.reload();
}

/** Takes the disk's Web Lock for this page's life; waits a few seconds for a page being replaced, then throws DiskInUseError. */
async function holdDiskLock(name: string, status: Status) {
  if (!navigator.locks) return; // no Web Locks: nothing to coordinate with
  lockName = name;
  const take = (opts: LockOptions) => new Promise<boolean>((resolve) => {
    navigator.locks.request(name, opts, (lock) => {
      if (!lock) { resolve(false); return; }
      resolve(true);
      return new Promise<void>((r) => { releaseLock = r; }); // held until the page goes away, or "Use it here" elsewhere
    }).catch(() => resolve(false)); // aborted
  });
  if (await take({ ifAvailable: true })) return;
  bootNote("the disk is in use by another tab; waiting for it");
  status("waiting", "disk-lock");
  const signal = AbortSignal.timeout(5000);
  if (!(await take({ signal }))) { bootNote("the disk is in use by another tab"); throw new DiskInUseError(); }
}

export async function bootLinux(status: Status) {
  if (!crossOriginIsolated) throw new Error("The page is not cross-origin isolated (COOP/COEP headers missing).");
  status("booting", "Linux (unkernel)");
  bootT0 = performance.now();
  bootNote(`unkernel: ${navigator.hardwareConcurrency} host threads, cross-origin isolated`);
  const cpus = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  // The baked images (scripts/bake-disk.mjs): each bake has its own data disk name.
  const manifest: DiskManifest | null = await fetch("/unk/disk.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null);
  if (!manifest) throw new Error("The Linux disk is missing: run `node scripts/bake-disk.mjs` (it writes public/unk/).");
  disk = manifest;
  bootNote(`disk ${manifest.data} (baked ${manifest.version})`);
  // The Service Worker keeps the images' blocks; tell it which disk is current.
  navigator.serviceWorker?.controller?.postMessage({ type: "disk-version", data: manifest.data });
  // One kernel per disk: two tabs (or a reload racing the page it replaces) that both mount the
  // IndexedDB overlay interleave their writes and corrupt ext4's journal ("JBD2: Invalid
  // checksum recovering data block", reproduced with two tabs, 3 of 3 runs). The lock is held
  // for this page's life and released when it goes away.
  await holdDiskLock(`v0id-disk-${manifest.version}`, status);
  // The machine as it was with next dev up and warm, if there is one this disk can resume
  // (src/snapshot.ts): restoring it takes about a second; starting next dev ~16 s.
  status("booting", "Linux (unkernel)");
  const restore = await findRestore(manifest, NEXT_PORT, bootNote, (loaded, total) => {
    const line = describeProgress({ what: "snapshot", loaded, total, done: loaded >= total });
    if (line) bootNote(line);
  });
  const { createKernel } = await loadUnkernel();
  const options = (r?: Restore) => ({
    worker: true,
    cpus: r ? r.snap.cpus ?? 1 : cpus,
    memoryMiB: 3072,
    jit: true, // hot aarch64 code compiled to wasm while it runs
    // Known by its SHA-256, so the bake's snapshot (taken from a file) matches it.
    distro: { kind: "http", url: `/unk/${manifest.distro}`, ...(manifest.distroSha256 ? { sha256: manifest.distroSha256 } : {}) },
    // The tab's changes are kept in IndexedDB, one store per baked image (a new bake
    // starts clean instead of laying old writes over new blocks).
    disks: [{ kind: "http", url: dataUrl(manifest), persist: storeName(manifest) }],
    // The only network: plain HTTP to these hosts is answered with the page's own fetch()
    // (unkernel's fetchRoutes), so only hosts that allow CORS can be on the list. With no
    // relay (servers: []), every other connection fails. The bake's snapshot has a network
    // card too (the default MAC), so this must stay given.
    net: { kind: "net", backend: { kind: "wisp", servers: [], routes: NET_ROUTES } },
    ...(r ? { restore: r.snap, transferRestore: true } : {}),
    onProgress: (p: unknown) => {
      const line = describeProgress(p);
      if (line) bootNote(line);
    },
    log: (msg: string) => bootNote(msg),
  }) as Parameters<typeof createKernel>[0] & { worker: true };
  try {
    restored = null;
    if (restore) {
      const t = performance.now();
      try {
        vm = await createKernel(options(restore));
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
      (vm as any)[k] = (...a: unknown[]) => { inflight++; return f(...a).finally(() => inflight--); };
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
    if (/404|not found|fetch/i.test(msg)) throw new Error(`The Linux disk images are missing: run \`node scripts/bake-disk.mjs\` (${msg})`);
    throw e;
  }
  // The data disk must have mounted: a corrupt overlay (two tabs once wrote it at the same
  // time, before the lock above) leaves /data unmounted. The machine stays up so the user's
  // files can be saved from it (saveProjects, repairDisk, resetLinux below).
  if ((await vm.exec("sh", ["-lc", "mountpoint -q /data"])).exitCode !== 0) {
    diskBroken = true;
    const why = (await vm.exec("sh", ["-lc", "dmesg | grep -iE 'jbd2|ext4-fs|kw-data' | tail -4"])).stdout.trim();
    bootNote(`the data disk did not mount (${why.replace(/\s+/g, " ").slice(0, 300)})`);
    throw new DiskBrokenError(why);
  }
  await restoreRescue();
  if ((await readFile("next.config.mjs")) !== NEXT_CONFIG) await writeFile("next.config.mjs", NEXT_CONFIG);
  // The panel's pages take their WebSocket from here (the bridge injects the shim that
  // asks for it): Next's dev client needs one to the guest, for HMR and to hydrate.
  Object.assign(window, { __factoryWS: guestWebSocket((port) => vm.connect(port) as any, NEXT_PORT, "/preview") });
  const st = vm.stats?.() as { cpus?: number } | undefined;
  bootNote(`Linux up: ${st?.cpus ?? cpus} CPUs, 3072 MiB; app at ${APP_DIR}`);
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
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void vm?.exec("sync").catch(() => {}), ms);
}
if (typeof document !== "undefined") {
  const now = () => { if (vm) void vm.exec("sync").catch(() => {}); };
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && now());
  addEventListener("pagehide", now);
}

/** Runs a shell command line in the app directory and returns its output. */
export async function exec(command: string, timeoutMs = 120_000, signal?: AbortSignal): Promise<{ code: number | null; output: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  // A caller's cancel (Ctrl+C in a terminal) kills the program in the guest too.
  signal?.addEventListener("abort", () => ctl.abort(), { once: true });
  try {
    const r = await vm.exec("sh", ["-lc", command], { cwd: APP_DIR, signal: ctl.signal });
    syncSoon();
    let output = (r.stdout + r.stderr).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
    if (output.length > 20_000) output = output.slice(0, 4000) + "\n…\n" + output.slice(-16_000);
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
  const r = await vm.exec("cat", [abs(path)], { encoding: "buffer" });
  return r.exitCode === 0 ? decoder.decode(r.stdout) : null;
}

export async function writeFile(path: string, content: string) {
  const full = abs(path);
  const r = await vm.exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1"', "sh", full], { input: content });
  if (r.exitCode !== 0) throw new Error(`could not write ${path}: ${r.stderr}`);
  syncSoon();
}

/** App-relative paths of the app's own files (no node_modules, .next or .git). */
export async function listFiles(): Promise<string[]> {
  const r = await vm.exec("find", [".", "-path", "./node_modules", "-prune", "-o", "-path", "./.next", "-prune", "-o", "-path", "./.git", "-prune", "-o", "-type", "f", "-print"], { cwd: APP_DIR });
  return r.stdout.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter((f) => f && f !== "package-lock.json" && f !== "next-env.d.ts").sort();
}

let nextUp: Promise<number> | undefined;
/**
 * Starts next dev --turbopack in the guest (unless a restored snapshot has it running);
 * resolves with ms until its first page. scripts/bake-disk.mjs starts it the same way
 * (START_NEXT there): Node's compile cache is on the disk, warm.
 */
export function startNext(onLog?: (line: string) => void): Promise<number> {
  return (nextUp ??= startNextOnce(onLog).catch((e) => { nextUp = undefined; throw e; }));
}
async function startNextOnce(onLog?: (line: string) => void): Promise<number> {
  return (async () => {
    const start = `cd ${APP_DIR} && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 NODE_COMPILE_CACHE=/home/user/.cache/node setsid nohup node_modules/.bin/next dev --turbopack -p ${NEXT_PORT} >> /tmp/next.log 2>&1 &)`;
    const t0 = performance.now();
    if (!restored) await vm.exec("sh", ["-lc", start]);
    bootNote(restored ? "next dev is running (restored)" : "starting next dev --turbopack");
    let seen = 0, lastCheck = performance.now(), wasAlive = true, restarts = 0;
    for (;;) {
      if (onLog) {
        const lines = (await nextLog()).split("\n");
        for (const l of lines.slice(seen)) if (l.trim()) onLog(l);
        seen = lines.length;
      }
      try {
        const r = await vm.fetch(`http://localhost:${NEXT_PORT}/preview`);
        await r.arrayBuffer();
        break; // any answer, even an error page, means next dev is up
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
      // The emulated CPU can kill a Node process outright (a kwemu trap, "unhandled trap
      // sig=7" in dmesg, seen once in ~15 cold starts): if next dev's server is gone,
      // start it again rather than wait forever.
      if (performance.now() - lastCheck > 5000) {
        lastCheck = performance.now();
        const alive = await vm.exec("sh", ["-lc", "pgrep -f 'next-serve[r]' >/dev/null || pgrep -f 'bin/nex[t] dev' >/dev/null"]);
        const now = alive.exitCode === 0;
        if (!now && wasAlive && restarts >= 2) throw new Error("next dev keeps exiting before its first page (see /tmp/next.log in the Linux tab)");
        if (performance.now() - t0 > 300_000) throw new Error("next dev did not answer within 5 minutes (see /tmp/next.log in the Linux tab)");
        if (!now && wasAlive && restarts < 2) {
          restarts++;
          const trap = (await vm.exec("sh", ["-lc", "dmesg | grep -i trap | tail -1"])).stdout.trim();
          bootNote(`next dev exited before its first page${trap ? ` (${trap})` : ""}; starting it again`);
          // Two calls: a shell whose own command line holds the start command would match the pattern.
          await vm.exec("sh", ["-lc", "pkill -9 -f 'next-serve[r]|bin/nex[t] dev'; true"]);
          await vm.exec("sh", ["-lc", start]);
        }
        wasAlive = now || !wasAlive;
      }
    }
    const ms = Math.round(performance.now() - t0);
    bootNote(`next dev answered its first page after ${(ms / 1000).toFixed(1)} s`);
    // From now on keep a snapshot of the warm machine for the next visit.
    if (disk) keepSnapshotFresh(vm, disk, NEXT_PORT, { busy: () => inflight > 0, log: bootNote, snapshotted: restored !== null });
    setHealth("up");
    watchNext();
    return ms;
  })();
}

// --- next dev's health ---------------------------------------------------------------
// Once up, next dev is watched: if its process is gone or it stops answering (an emulator
// trap, an agent's `rm -rf .next`, a crash), it is started again, with backoff, and the
// page hears "restarting" / "up" / "down" (onPreviewHealth) instead of a stale preview.

export type PreviewHealth = "starting" | "up" | "restarting" | "down";
let health: PreviewHealth = "starting";
const healthListeners = new Set<(h: PreviewHealth, detail?: string) => void>();
function setHealth(h: PreviewHealth, detail?: string) {
  if (h === health && !detail) return;
  health = h;
  for (const l of healthListeners) l(h, detail);
}
/** The preview's next dev: starting, up, restarting, or down (gave up; restartPreview() tries again). */
export const previewHealth = () => health;
/** Calls `listener` whenever next dev's health changes; returns the unsubscribe. */
export function onPreviewHealth(listener: (h: PreviewHealth, detail?: string) => void) {
  healthListeners.add(listener);
  return () => healthListeners.delete(listener);
}

async function nextAnswers(timeoutMs = 8000): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await vm.fetch(`http://localhost:${NEXT_PORT}/preview`, { method: "HEAD", signal: ctl.signal });
    await r.arrayBuffer().catch(() => {});
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
/** A TCP connect to next dev's port, no request (no render, no log line, no disk write). */
async function nextListening(timeoutMs = 4000): Promise<boolean> {
  try {
    const sock = await Promise.race([vm.connect(NEXT_PORT), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs))]);
    void Promise.resolve((sock as { close(): unknown }).close()).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
async function nextProcessAlive(): Promise<boolean> {
  const r = await vm.exec("sh", ["-lc", "pgrep -f 'next-serve[r]' >/dev/null || pgrep -f 'bin/nex[t] dev' >/dev/null"]);
  return r.exitCode === 0;
}

let watching = false, restarting: Promise<number> | null = null;
function watchNext() {
  if (watching) return;
  watching = true;
  let misses = 0;
  const tick = async () => {
    if (diskGone) return;
    if (!restarting && document.visibilityState !== "hidden") {
      // A process that is gone is down at once; one that is there but not listening, after
      // 3 misses in a row.
      const alive = await nextProcessAlive().catch(() => true);
      const answers = alive && (await nextListening());
      misses = !alive ? 3 : answers ? 0 : misses + 1;
      if (misses >= 3) {
        misses = 0;
        const trap = (await vm.exec("sh", ["-lc", "dmesg | grep -i 'unhandled trap' | tail -1; tail -3 /tmp/next.log"]).catch(() => ({ stdout: "" }))).stdout.trim();
        bootNote(`next dev is ${alive ? "not answering" : "gone"}; restarting it${trap ? ` (${trap.replace(/\s+/g, " ").slice(0, 300)})` : ""}`);
        await restartPreview().catch(() => {});
      }
    }
    setTimeout(() => void tick(), 3000);
  };
  setTimeout(() => void tick(), 3000);
}

/**
 * Stops next dev (if it is still there) and starts it again; resolves with ms until it
 * answers. Retries after 1 s, then 3 s, before it gives up ("down"). The factory's
 * "Restart preview" calls it; the watchdog does too.
 */
export function restartPreview(): Promise<number> {
  return (restarting ??= (async () => {
    const t0 = performance.now();
    const start = `cd ${APP_DIR} && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 NODE_COMPILE_CACHE=/home/user/.cache/node setsid nohup node_modules/.bin/next dev --turbopack -p ${NEXT_PORT} >> /tmp/next.log 2>&1 &)`;
    // Short gaps: the restart itself is the slow part (next dev's start, ~5-20 s with the warm cache).
    for (const [attempt, backoff] of [[1, 0], [2, 1000], [3, 3000]] as const) {
      setHealth("restarting", `attempt ${attempt}`);
      await new Promise((r) => setTimeout(r, backoff));
      // Two calls: a shell whose own command line holds the start command would match the pattern.
      await vm.exec("sh", ["-lc", "pkill -9 -f 'next-serve[r]|bin/nex[t] dev|[p]ool_entry'; true"]);
      await vm.exec("sh", ["-lc", start]);
      const until = performance.now() + 180_000;
      while (performance.now() < until) {
        if (await nextAnswers(5000)) {
          const ms = Math.round(performance.now() - t0);
          bootNote(`next dev restarted; it answered after ${(ms / 1000).toFixed(1)} s`);
          setHealth("up");
          return ms;
        }
        if (!(await nextProcessAlive())) break; // died again: next attempt
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    setHealth("down", "next dev keeps exiting (see /tmp/next.log in the Linux tab)");
    throw new Error("next dev keeps exiting (see /tmp/next.log in the Linux tab)");
  })().finally(() => { restarting = null; }));
}

/** True when the open project's files differ from the baked starter's (node_modules and .next aside). */
export async function projectTouched(): Promise<boolean> {
  // BusyBox diff has no -x: compare the two trees' checksum lists instead.
  const r = await vm.exec("sh", ["-lc", `test -d ~/.factory/starter || exit 0
h() { cd "$1" && find . \\( -path ./node_modules -o -path ./.next -o -path ./.git \\) -prune -o -type f ! -name next-env.d.ts -print | sort | xargs -r md5sum; }
[ "$(h ~/.factory/starter)" = "$(h ${APP_DIR})" ] && exit 1 || exit 0`]);
  return r.exitCode === 0;
}

/** next dev's log so far. */
export async function nextLog(): Promise<string> {
  const r = await vm.exec("cat", ["/tmp/next.log"]);
  return r.stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

/** An HTTP request to the guest's next dev (path includes /preview). */
export function fetchApp(path: string, init?: RequestInit): Promise<Response> {
  return vm.fetch(`http://localhost:${NEXT_PORT}${path}`, init);
}

/** A TCP stream to a port on the guest's loopback, over vsock (for WebSockets). */
export function connectApp(port = NEXT_PORT) {
  return vm.connect(port);
}

/** An interactive login shell in the app directory, on its own pty (for the Linux tab). */
export async function spawnShell({ cols = 100, rows = 30, cwd = APP_DIR }: { cols?: number; rows?: number; cwd?: string } = {}) {
  const pty = await vm.spawn(undefined, undefined, { cols, rows, cwd });
  return {
    output: pty.output,
    /** The shell's working directory now (the Linux tab keeps it for the next visit). */
    cwd: () => vm.exec("readlink", [`/proc/${pty.pid}/cwd`]).then((r) => r.stdout.trim() || null, () => null),
    write: (data: string | Uint8Array) => void pty.write(data),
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
  const r = await vm.exec(cmd, args, { cwd: opts.cwd ?? APP_DIR, input: opts.input, env: opts.env, encoding: "buffer", timeout: opts.timeoutMs ?? 600_000, maxBuffer: 512 * 2 ** 20 } as Parameters<VM["exec"]>[2]);
  syncSoon();
  return r as unknown as { stdout: Uint8Array; stderr: Uint8Array; exitCode: number | null };
}

/** True once bootLinux() has finished. */
export const linuxBooted = () => vm !== undefined;

/**
 * "New project": the app's files back to the baked starter's, keeping node_modules and
 * Turbopack's cache (so next dev stays up and warm; it hot-reloads the change).
 */
export async function resetDisk() {
  const r = await vm.exec("sh", ["-lc", `test -d ~/.factory/starter || exit 3
cd ${APP_DIR} && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next -exec rm -rf {} + && cp -a ~/.factory/starter/. ${APP_DIR}/`]);
  if (r.exitCode === 3) throw new Error("This disk has no starter copy (bake it again with scripts/bake-disk.mjs).");
  if (r.exitCode !== 0) throw new Error(`reset failed: ${r.stderr}`);
  // Keep the factory's own next.config (bootLinux writes it when it differs).
  if ((await readFile("next.config.mjs")) !== NEXT_CONFIG) await writeFile("next.config.mjs", NEXT_CONFIG);
}

// --- projects ----------------------------------------------------------------------
// One disk, many projects. The current project is ${APP_DIR}; the others are parked in
// ~/projects/<id>/. node_modules and Turbopack's cache are shared, so switching is a move of
// the projects' own files, and next dev, which keeps running, hot-reloads the change.

export type Project = { id: string; name: string; createdAt: number; updatedAt: number; current: boolean };

const PROJECTS_SH = `set -e
META=~/.factory/projects.json
CUR=~/.factory/current
mkdir -p ~/.factory ~/projects
[ -f "$META" ] || echo '[{"id":"p1","name":"My app","createdAt":0,"updatedAt":0}]' > "$META"
[ -f "$CUR" ] || echo p1 > "$CUR"
park() { # the app's own files to ~/projects/$1
  mkdir -p ~/projects/"$1"
  cd ${APP_DIR} && find . -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .next -exec mv {} ~/projects/"$1"/ \\;
}
unpark() { # ~/projects/$1 (or the starter) into the app
  if [ -d ~/projects/"$1" ]; then (cd ~/projects/"$1" && find . -mindepth 1 -maxdepth 1 -exec mv {} ${APP_DIR}/ \\;); rmdir ~/projects/"$1"
  else cp -a ~/.factory/starter/. ${APP_DIR}/; fi
}
cmd=$1; shift
case "$cmd" in
  current) cat "$CUR" ;;
  switch) cur=$(cat "$CUR"); [ "$cur" = "$1" ] && exit 0; park "$cur"; unpark "$1"; echo "$1" > "$CUR" ;;
  new) cur=$(cat "$CUR"); park "$cur"; cp -a ~/.factory/starter/. ${APP_DIR}/; echo "$1" > "$CUR" ;;
  delete) [ "$(cat "$CUR")" = "$1" ] && { echo "cannot delete the open project" >&2; exit 2; }; rm -rf ~/projects/"$1" ;;
esac
`;

async function projectsSh(...args: string[]) {
  const r = await vm.exec("sh", ["-c", PROJECTS_SH, "projects", ...args]);
  syncSoon();
  if (r.exitCode !== 0) throw new Error(r.stderr.trim() || `projects ${args[0]} failed`);
  return r.stdout.trim();
}
async function readMeta(): Promise<Omit<Project, "current">[]> {
  await projectsSh("current");
  const r = await vm.exec("cat", ["/home/user/.factory/projects.json"]);
  try { return JSON.parse(r.stdout); } catch { return []; }
}
async function writeMeta(list: Omit<Project, "current">[]) {
  await vm.exec("sh", ["-c", "cat > ~/.factory/projects.json"], { input: JSON.stringify(list, null, 1) });
}
/** Puts the factory's next.config.mjs back if the project's differs (the preview needs its basePath). */
export async function ensureNextConfig() { await keepConfig(); }
async function keepConfig() {
  if ((await readFile("next.config.mjs")) !== NEXT_CONFIG) await writeFile("next.config.mjs", NEXT_CONFIG);
}

/** Every project, the open one marked current, most recently changed first. */
export async function listProjects(): Promise<Project[]> {
  const list = await readMeta();
  const cur = await projectsSh("current");
  return list.map((p) => ({ ...p, current: p.id === cur })).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** A new project from the starter app, opened. */
export async function createProject(name: string): Promise<Project> {
  const now = Date.now();
  const id = `p${now.toString(36)}`;
  const list = await readMeta();
  await projectsSh("new", id);
  list.push({ id, name: name.trim() || "Untitled", createdAt: now, updatedAt: now });
  await writeMeta(list);
  await keepConfig();
  return { id, name: name.trim() || "Untitled", createdAt: now, updatedAt: now, current: true };
}

/** Opens a project (parks the open one). */
export async function switchProject(id: string) {
  const list = await readMeta();
  if (!list.some((p) => p.id === id)) throw new Error(`no project ${id}`);
  await projectsSh("switch", id);
  await keepConfig();
}

export async function renameProject(id: string, name: string) {
  const list = await readMeta();
  const p = list.find((x) => x.id === id);
  if (!p) throw new Error(`no project ${id}`);
  p.name = name.trim() || p.name;
  await writeMeta(list);
}

/** Deletes a parked project (not the open one). */
export async function deleteProject(id: string) {
  await projectsSh("delete", id);
  await writeMeta((await readMeta()).filter((p) => p.id !== id));
}

/** Marks the open project as changed now (call after the agent or the editor writes). */
export async function touchProject() {
  const cur = await projectsSh("current");
  const list = await readMeta();
  const p = list.find((x) => x.id === cur);
  if (p) { p.updatedAt = Date.now(); await writeMeta(list); }
}
