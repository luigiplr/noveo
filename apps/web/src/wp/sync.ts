// A WordPress project's code, from Linux's disk into the WordPress host: the files that changed
// since the last sync, and the ones that are gone. The disk is looked at cheaply every few
// seconds (is anything newer than the last sync?), and fully only when something is.
//
// Only code goes this way. The site's own state (database, uploads, what the admin installs)
// stays in the host; see src/wp/protocol.ts.
import { markLooked } from "@/projectSaves";
import { APP_DIR, guestExec } from "@/linux";
import type { FileEntry } from "./protocol";
import { hostState, reloadSite, syncFiles } from "./host";

const dec = new TextDecoder();
/** Never sent: Linux's own folders, the site's state, and the project's notes for fx. */
const PRUNE = ["./node_modules", "./.next", "./.git", "./database", "./uploads", "./upgrade", "./cache", "./noveo-backups"];
const SKIP_FILES = new Set(["AGENTS.md", ".gitignore"]);
const MARK = "$HOME/.factory/wp-synced";
const BATCH = 300;

/** path → "size|mtime" as last sent. */
let known = new Map<string, string>();
let forProject: string | null = null;
let running: Promise<void> | null = null;
let again = false;
/** While above 0, no sync starts: code is going onto the disk that the site already has. */
let held = 0;

const pruneExpr = `\\( ${PRUNE.map((p) => `-path ${p}`).join(" -o ")} \\) -prune -o`;

async function sh(script: string, input?: Uint8Array) {
  const r = await guestExec("sh", ["-c", script], { input, timeoutMs: 120_000 });
  return { ok: r.exitCode === 0, out: r.stdout, err: dec.decode(r.stderr) };
}

/** Whether anything under the project changed since the last sync (a file, or a folder's list). */
async function anythingNewer(): Promise<boolean> {
  const r = await sh(`cd ${APP_DIR} && [ -f ${MARK} ] || { echo y; exit 0; }; find . ${pruneExpr} -newer ${MARK} -print 2>/dev/null | head -1`);
  return dec.decode(r.out).trim() !== "";
}

async function scan(): Promise<Map<string, string>> {
  // Touch the mark first: a write during the scan is seen next time, never lost.
  const r = await sh(`mkdir -p $HOME/.factory && ${markLooked(MARK)} && cd ${APP_DIR} && find . ${pruneExpr} -type f -exec stat -c '%s|%y|%n' {} + 2>/dev/null; true`);
  const out = new Map<string, string>();
  for (const line of dec.decode(r.out).split("\n")) {
    const a = line.indexOf("|"), b = line.indexOf("|", a + 1);
    if (a < 0 || b < 0) continue;
    const path = line.slice(b + 1).replace(/^\.\//, "");
    if (!path || SKIP_FILES.has(path)) continue;
    out.set(path, line.slice(0, b));
  }
  return out;
}

async function read(paths: string[]): Promise<FileEntry[]> {
  const { unpackTar } = await import("modern-tar");
  const files: FileEntry[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const list = paths.slice(i, i + BATCH).map((p) => `./${p}`).join("\n") + "\n";
    const r = await sh(`cd ${APP_DIR} && tar cf - -T -`, new TextEncoder().encode(list));
    if (!r.ok && !r.out.length) throw new Error(`tar failed in Linux: ${r.err.trim().slice(0, 300)}`);
    for (const e of await unpackTar(r.out)) if (e.header.type === "file" && e.data) files.push({ path: e.header.name.replace(/^\.\//, ""), data: e.data });
  }
  return files;
}

// Screens where a reload would lose what someone is typing.
const EDITING = /\/wp-admin\/(post\.php|post-new\.php|site-editor\.php|customize\.php|theme-editor\.php|plugin-editor\.php)/;

async function once(project: string, full: boolean) {
  if (forProject !== project) { known = new Map(); forProject = project; full = true; }
  if (!full && !(await anythingNewer())) return;
  const now = await scan();
  const changed = [...now].filter(([p, v]) => full || known.get(p) !== v).map(([p]) => p);
  const removed = [...known.keys()].filter((p) => !now.has(p));
  if (!changed.length && !removed.length) { known = now; return; }
  const write = await read(changed);
  if (hostState().project !== project) return;
  await syncFiles(write, removed);
  known = now;
  if (!full && hostState().phase === "ready" && !EDITING.test(hostState().path)) await reloadSite().catch(() => {});
}

/** Sends what changed (everything, with `full`) for the open project. One at a time; a call during one runs once after it. */
export function syncProject(project: string, full = false): Promise<void> {
  if (held) return Promise.resolve();
  if (running) { again = true; return running; }
  const run = (async () => {
    do {
      again = false;
      try { await once(project, full); } catch (e) { console.warn("[wp] sync", e); }
      full = false;
    } while (again);
  })();
  running = run.finally(() => { running = null; });
  return running;
}

/**
 * Runs `write`, which puts code on the disk that the site already has (a restore's), with syncs
 * held; then counts what the disk holds as sent. Otherwise the next sync sends every file back
 * into the site, which writes and saves them all a second time.
 */
export async function asAlreadySent(project: string, write: () => Promise<void>): Promise<void> {
  held++;
  try {
    await running?.catch(() => {});
    await write();
    known = await scan();
    forProject = project;
  } finally {
    held--;
  }
}

/** Forgets what was sent (another project opened, or the host started over). */
export function resetSync() {
  known = new Map();
  forProject = null;
}
