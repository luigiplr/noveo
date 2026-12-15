// Downloads a CLI into the guest, once per browser: every project uses the same copy, under
// ~/.local/share/noveo/harness on the Linux disk (outside the project folder, so it is never
// part of a project's files, versions or exports). The guest fetches it itself, with the
// disk's Bun through the page's network proxy (src/guestNet.ts), so a few hundred MB never
// pass through the page's memory. A packed CLI comes from Noveo's own static assets
// (scripts/pack-harness.mjs, listed in /harness/index.json); otherwise, and under pnpm dev,
// from npm. Either is checked against its SHA-512 and lands under a temporary name, so
// a cut or wrong download leaves nothing that looks installed.
import * as linux from "@/linux";
import { linuxReady } from "@/ui/factory";
import { CLIS, TOOLS, isCli, type Cli, type CliId } from "./catalog";
import { harnessState, loadHarness, loadPacks, packFor, setHarnessState } from "./state";
import { detectGateways } from "./gateways";
import { UNPACK } from "./unpack";
import { BROWSER_UNPACK_MAX, stagePack, type StagedPack } from "./downloadPack";

let started = false;
/** Loads the saved choices and, once Linux is up, asks it what is installed. Once per page. */
export function ensureHarness() {
  if (started) return;
  started = true;
  const loaded = Promise.all([loadHarness(), loadPacks()]);
  void checkInstalled().then(() => loaded).then(reinstallKept).catch(() => {});
  void detectGateways();
  void warmPacks();
}

/** Once Linux is up and the page is idle, has the Service Worker keep the packed CLIs (public/harness-sw.js), the chosen ones first. */
async function warmPacks() {
  await Promise.all([linuxReady, loadHarness()]);
  await new Promise<void>((r) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => r(), { timeout: 30_000 }) : setTimeout(r, 5_000)));
  const s = harnessState();
  const first = [...new Set([s.all, ...Object.values(s.byProject)].filter(isCli))];
  navigator.serviceWorker?.controller?.postMessage({ type: "harness-warm", first });
}

/** The chosen CLI not on this Linux disk (another tab's disk slot, a new bake), installed again from this browser's copy without asking. */
async function reinstallKept() {
  const s = harnessState();
  for (const id of new Set([s.all, ...Object.values(s.byProject)].filter(isCli))) {
    if (s.installed[id] === false && (await packKept(id))) await installCli(id);
  }
}

/** Whether this browser keeps every part of a CLI's packed copy (public/harness-sw.js), so installing reads nothing from the network. */
async function packKept(id: CliId) {
  const pack = packFor(CLIS[id]);
  if (!pack || typeof caches === "undefined") return false;
  try {
    const cache = await caches.open("harness-v1");
    for (let i = 0; i < pack.parts; i++) if (!(await cache.match(new URL(pack.base + i, location.origin).href))) return false;
    return true;
  } catch { return false; }
}

const ROOT = "/home/user/.local/share/noveo/harness";
const cliDir = (c: Cli) => `${ROOT}/${c.id}-${c.version}${c.packRev ? `-r${c.packRev}` : ""}`;
export const cliBin = (c: Cli) => `${cliDir(c)}/${c.bin}`;

const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

// Bun, not wget: Bun's fetch follows the proxy and trusts its CA in every login shell, and streams
// the hash as it writes. Progress goes to a file the page reads every second.
const FETCH = `import { createWriteStream, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const [url, out, sum, progress] = process.argv.slice(2);
const res = await fetch(url);
if (!res.ok || !res.body) { console.error("download failed: HTTP " + res.status); process.exit(2); }
const hash = createHash("sha512"); const file = createWriteStream(out);
let n = 0, last = 0;
for await (const chunk of res.body) {
  hash.update(chunk); n += chunk.length;
  if (!file.write(chunk)) await new Promise((r) => file.once("drain", r));
  if (Date.now() - last > 500) { last = Date.now(); writeFileSync(progress, String(n)); }
}
await new Promise((r, j) => file.end((e) => (e ? j(e) : r())));
writeFileSync(progress, String(n));
if (hash.digest("hex") !== sum) { console.error("the download didn't match npm's checksum"); process.exit(3); }
`;

/** Asks the guest which CLIs are installed. */
async function checkInstalled() {
  await linuxReady;
  const entries = await Promise.all(Object.values(CLIS).map(async (c) =>
    [c.id, (await linux.exec(`test -x ${q(cliBin(c))}`, 15_000)).code === 0] as const));
  setHarnessState({ installed: Object.fromEntries(entries) });
}

/** Shell lines that fetch a CLI's search tools once (shared by every CLI) and link them onto PATH. */
function toolLines(c: Cli): string[] {
  return (c.tools ?? []).map((t) => {
    const tool = TOOLS[t];
    const dir = `${ROOT}/tools/${t}`;
    const bin = `${dir}/${tool.file}`;
    return `if ! [ -x ${q(bin)} ]; then rm -rf ${q(dir)} && mkdir -p ${q(dir)} && cd ${q(dir)} && bun /tmp/noveo-harness-fetch.mjs ${q(tool.tarball)} t.tgz ${tool.sha512} progress && tar xzf t.tgz ${q(tool.file)} && rm -f t.tgz progress; fi; mkdir -p "$HOME/.local/bin" && ln -sf ${q(bin)} "$HOME/.local/bin/${t}"`;
  });
}

/** Extra packages missing from an older install, then their auto-discovered copies. */
function extensionFetchLines(c: Cli, dir: string): string[] {
  return (c.extensions ?? []).map((extension, i) => {
    const source = `${dir}/${extension.path}`;
    const archive = `${dir}/.extension-${i}.tgz`;
    const progress = `${dir}/.extension-${i}.progress`;
    return `if ! [ -f ${q(`${source}/package.json`)} ]; then rm -rf ${q(source)} && mkdir -p ${q(source)} && bun /tmp/noveo-harness-fetch.mjs ${q(extension.tarball)} ${q(archive)} ${extension.sha512} ${q(progress)} && tar xzf ${q(archive)} -C ${q(source)} --strip-components 1 && rm -f ${q(archive)} ${q(progress)}; fi`;
  });
}

function extensionSyncLines(c: Cli): string[] {
  return (c.extensions ?? []).flatMap((extension) => {
    if (!extension.target) return [];
    const source = `${cliDir(c)}/${extension.path}`;
    const parent = extension.target.slice(0, extension.target.lastIndexOf("/"));
    return [`mkdir -p ${q(parent)} && rm -rf ${q(extension.target)} && cp -R ${q(source)} ${q(extension.target)}`];
  });
}

/** Pi finds these in ~/.pi/agent/extensions. No sign-in data is part of the copy. */
async function ensureExtensions(c: Cli) {
  if (!c.extensions?.length) return;
  await linux.writeGuestFile("/tmp/noveo-harness-fetch.mjs", FETCH);
  const r = await linux.exec(["set -e", ...extensionFetchLines(c, cliDir(c)), ...extensionSyncLines(c)].join("\n"), 5 * 60_000);
  if (r.code !== 0) throw new Error(r.output.trim().split("\n").at(-1) || `Couldn't install ${c.name}'s extensions.`);
}

/** Beside a CLI start: its search tools, for a copy installed before it had them. Best effort. */
export async function ensureTools(id: CliId) {
  const lines = toolLines(CLIS[id]);
  if (!lines.length) return;
  await linux.writeGuestFile("/tmp/noveo-harness-fetch.mjs", FETCH);
  await linux.exec(["set -e", ...lines].join("\n"), 5 * 60_000).catch(() => {});
}

// Claude Code keeps its first-run answers in ~/.claude.json (no secrets: the key stays in the
// environment). Merged before each start so it opens straight into a session in the project.
const CLAUDE_FIRST_RUN = `const fs = require("node:fs"), f = process.env.HOME + "/.claude.json", dir = process.argv[1], theme = process.argv[2];
let c = {}; try { c = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
Object.assign(c, { hasCompletedOnboarding: true, bypassPermissionsModeAccepted: true, theme: c.theme || theme });
c.projects = c.projects || {}; c.projects[dir] = { ...c.projects[dir], hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true };
fs.writeFileSync(f, JSON.stringify(c, null, 2));`;

/** Before a CLI starts: answers its first-run questions, so it doesn't ask them. */
export async function prepareCli(id: CliId) {
  // The machine's guide (how small it is, what not to run) as the CLI's user-level instructions.
  await import("@/ui/fxEnvironment").then((m) => m.installCliGuide(id)).catch(() => {});
  await ensureExtensions(CLIS[id]);
  if (id !== "claude") return;
  const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  await linux.guestExec("sh", ["-lc", 'exec bun -e "$0" "$1" "$2"', CLAUDE_FIRST_RUN, linux.APP_DIR, theme]).catch(() => {});
}

let running: AbortController | null = null;

/** Downloads and unpacks a CLI in the background; the composer shows its progress. */
export async function installCli(id: CliId) {
  if (running) return;
  const c = CLIS[id];
  running = new AbortController();
  const signal = running.signal;
  // An idle warm may be fetching every other CLI: put this one next instead of waiting for them.
  navigator.serviceWorker?.controller?.postMessage({ type: "harness-warm", first: [id], urgent: true });
  const pack = packFor(c);
  const total = pack?.size ?? c.download;
  const unpacked = pack?.unpacked ?? c.installed;
  setHarnessState({ download: { id, bytes: 0, total }, error: null });
  const part = `${cliDir(c)}.part`;
  const progress = `${part}/progress`;
  let staged: StagedPack | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;
  const report = (bytes: number, preparing = false) => {
    const d = harnessState().download;
    if (d?.id !== id) return;
    // Guest cat calls can finish out of order; never move the displayed byte count backwards.
    const next = Math.max(d.bytes, Math.min(total, bytes));
    if (next !== d.bytes || preparing !== !!d.preparing) setHarnessState({ download: { id, bytes: next, total, preparing } });
  };
  try {
    await linuxReady;
    const shm = pack ? linux.guestSharedMemory() : undefined;
    const plainSize = pack?.unpacked;
    const staging = pack && plainSize && plainSize <= BROWSER_UNPACK_MAX && shm
      ? stagePack(shm, { ...pack, unpacked: plainSize }, signal, report)
      : null;
    // The browser download and the guest script write can wait on different CPUs: overlap them.
    const [scriptReady, got] = await Promise.allSettled([linux.writeGuestFile("/tmp/noveo-harness-fetch.mjs", FETCH), staging]);
    if (got.status === "fulfilled") staged = got.value;
    if (scriptReady.status === "rejected") throw scriptReady.reason;
    if (got.status === "rejected") {
      if (signal.aborted) throw got.reason;
      // A kernel without a usable memfd keeps the proxy installer. A failed fetch is retried there too.
      setHarnessState({ download: { id, bytes: 0, total } });
    }
    if (pack && !staged) await linux.writeGuestFile("/tmp/noveo-harness-unpack.mjs", UNPACK);
    // Browser-staged downloads report their own bytes; don't spend guest CPU polling them.
    if (!staged) poll = setInterval(() => {
      void linux.exec(`cat ${q(progress)} 2>/dev/null`, 5_000).then((r) => {
        const bytes = Number(r.output.trim());
        if (Number.isFinite(bytes) && bytes > 0) report(bytes);
      });
    }, 1000);
    const script = [
      "set -e",
      // Room for the download and what it unpacks to, with some to spare.
      `need=$(( (${total} + ${unpacked}) / 1024 + 65536 )); mkdir -p ${q(ROOT)}`,
      `free=$(df -Pk ${q(ROOT)} | awk 'NR==2 {print $4}'); if [ "$free" -lt "$need" ]; then echo "Linux needs $(( need / 1024 )) MB free for this and has $(( free / 1024 )) MB." >&2; exit 4; fi`,
      `rm -rf ${q(part)} && mkdir -p ${q(part)} && cd ${q(part)}`,
      ...(pack
        ? [staged
          ? `tar xf ${q(staged.path)} && rm -f progress`
          : `bun /tmp/noveo-harness-unpack.mjs ${q(new URL(pack.base, location.origin).href)} ${pack.parts} ${pack.sha512} ${pack.windowLog} progress && rm -f progress`]
        : [`bun /tmp/noveo-harness-fetch.mjs ${q(c.tarball)} pkg.tgz ${c.sha512} progress`, `tar xzf pkg.tgz ${c.files.map(q).join(" ")} && rm -f pkg.tgz progress`]),
      ...(!pack ? extensionFetchLines(c, part) : []),
      `chmod 755 ${q(c.bin)}`,
      // Older versions of this CLI go; the new one appears under its real name in one step.
      `for d in ${q(ROOT)}/${c.id}-*; do [ "$d" = ${q(part)} ] || rm -rf "$d"; done`,
      `mv ${q(part)} ${q(cliDir(c))}`,
      ...extensionSyncLines(c),
      ...toolLines(c),
    ].join("\n");
    const r = await linux.exec(script, 45 * 60_000, signal);
    if (signal.aborted) throw new Error("cancelled");
    if (r.code !== 0) throw new Error(r.output.trim().split("\n").at(-1) || "The download stopped.");
    setHarnessState({ installed: { ...harnessState().installed, [id]: true }, download: null });
  } catch (e) {
    const cancelled = signal.aborted;
    void linux.exec(`rm -rf ${q(part)}`, 30_000);
    setHarnessState({ download: null, error: cancelled ? null : { id, text: String((e as Error)?.message ?? e) } });
  } finally {
    if (poll) clearInterval(poll);
    if (staged) await staged.file.close().catch(() => {});
    running = null;
  }
}

export const cancelInstall = () => running?.abort();

/** Frees the disk space a CLI takes. */
export async function removeCli(id: CliId) {
  const c = CLIS[id];
  const extensions = (c.extensions ?? []).flatMap((extension) => extension.target ? [` ${q(extension.target)}`] : []).join("");
  await linux.exec(`rm -rf ${q(ROOT)}/${c.id}-*${extensions}`, 60_000);
  setHarnessState({ installed: { ...harnessState().installed, [id]: false } });
}
