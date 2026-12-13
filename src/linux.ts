// Linux in this tab: unkernel (a real Linux kernel compiled to WebAssembly, with an
// emulated aarch64 user space) booted from two images served next to the page:
// Alpine (read-only) and a baked data disk with Node.js and the starter Next.js app,
// node_modules included (scripts/bake-disk.mjs). The tab's writes to the data disk are
// kept in IndexedDB, so the app survives a reload. Nothing here uses the network:
// the panel reaches `next dev --turbopack` in the guest over vsock (vm.fetch).
import { createKernel } from "unkernel/web";
import { guestWebSocket } from "./guestws";

export const APP_DIR = "/home/user/app";
/** The guest's next dev listens on the factory's own port, so Host matches the page's Origin (server actions check it). */
export const NEXT_PORT = Number(location.port || 80);
export type Status = (phase: string, detail?: string) => void;

type VM = Awaited<ReturnType<typeof createKernel>>;
let vm: VM;
const decoder = new TextDecoder();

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
  experimental: {
    turbopackFileSystemCacheForDev: true,
    serverActions: { allowedOrigins: ["localhost:${NEXT_PORT}", "127.0.0.1:${NEXT_PORT}"] },
  },
};
`;

export async function bootLinux(status: Status) {
  if (!crossOriginIsolated) throw new Error("The page is not cross-origin isolated (COOP/COEP headers missing).");
  status("booting", "Linux (unkernel)");
  bootT0 = performance.now();
  bootNote(`unkernel: ${navigator.hardwareConcurrency} host threads, cross-origin isolated`);
  const cpus = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  // The baked images (scripts/bake-disk.mjs): each bake has its own data disk name.
  const manifest = await fetch("/unk/disk.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null);
  if (!manifest) throw new Error("The Linux disk is missing: run `node scripts/bake-disk.mjs` (it writes public/unk/).");
  bootNote(`disk ${manifest.data} (baked ${manifest.version})`);
  // The Service Worker keeps the images' blocks; tell it which disk is current.
  navigator.serviceWorker?.controller?.postMessage({ type: "disk-version", data: manifest.data });
  try {
    vm = await createKernel({
      worker: true,
      cpus,
      memoryMiB: 3072,
      jit: true, // hot aarch64 code compiled to wasm while it runs
      distro: { kind: "http", url: `/unk/${manifest.distro}` },
      // The tab's changes are kept in IndexedDB, one store per baked image (a new bake
      // starts clean instead of laying old writes over new blocks).
      disks: [{ kind: "http", url: `/unk/${manifest.data}`, persist: `v0id-disk-${manifest.version}` }],
      onProgress: (p: unknown) => {
        const line = describeProgress(p);
        if (line) bootNote(line);
      },
      log: (msg: string) => bootNote(msg),
    } as Parameters<typeof createKernel>[0] & { worker: true });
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

/** App-relative paths of the app's own files (no node_modules or .next). */
export async function listFiles(): Promise<string[]> {
  const r = await vm.exec("find", [".", "-path", "./node_modules", "-prune", "-o", "-path", "./.next", "-prune", "-o", "-type", "f", "-print"], { cwd: APP_DIR });
  return r.stdout.split("\n").map((l) => l.trim().replace(/^\.\//, "")).filter((f) => f && f !== "package-lock.json" && f !== "next-env.d.ts").sort();
}

let nextUp: Promise<number> | undefined;
/** Starts next dev --turbopack in the guest; resolves with ms until its first page. */
export function startNext(onLog?: (line: string) => void): Promise<number> {
  return (nextUp ??= (async () => {
    await vm.exec("sh", ["-lc", `cd ${APP_DIR} && : > /tmp/next.log && (NEXT_TELEMETRY_DISABLED=1 setsid nohup node_modules/.bin/next dev --turbopack -p ${NEXT_PORT} >> /tmp/next.log 2>&1 &)`]);
    const t0 = performance.now();
    bootNote("starting next dev --turbopack");
    let seen = 0;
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
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    const ms = Math.round(performance.now() - t0);
    bootNote(`next dev answered its first page after ${(ms / 1000).toFixed(1)} s`);
    return ms;
  })());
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
export async function spawnShell({ cols = 100, rows = 30 }: { cols?: number; rows?: number } = {}) {
  const pty = await vm.spawn(undefined, undefined, { cols, rows, cwd: APP_DIR });
  return {
    output: pty.output,
    write: (data: string | Uint8Array) => void pty.write(data),
    resize: (c: number, r: number) => pty.resize(c, r),
    close: () => void pty.close(),
    ended: pty.ended,
  };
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
