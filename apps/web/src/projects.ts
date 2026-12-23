// Projects live outside Linux's disk, so any tab, any disk and any bake can open them:
//   - their list in IndexedDB (the "projects.list" key of src/ui/kv.ts), shared by every tab;
//   - their own files (no node_modules, no .next) as one tar each in OPFS, v0id-projects/<id>.tar,
//     saved a moment after each change (src/linux.ts saveOpen);
//   - who has one open: a Web Lock per project, held by the tab that has it open, so a project is
//     never open in two tabs. Another tab sees it held and shows it as open elsewhere.
// A tab's disk is a cache of the project it has open. `rev` (the time its files were last
// saved) tells a disk that is behind the saved files from one that has edits not saved yet.
import { readSaved } from "./projectSaves";
import { kv } from "@/ui/kv";

/** A project's kind: a Next.js app (the default), another Node framework (src/frameworks.ts), or a WordPress site's code (src/wp/). */
export type ProjectKind = import("./frameworks").NodeKind | "wordpress";
export type ProjectMeta = { id: string; name: string; createdAt: number; updatedAt: number; rev: number; kind?: ProjectKind; /** The app package in an imported monorepo, relative to its root (for example apps/web). */ workdir?: string; wp?: import("./wp/protocol").WpSettings; /** Linux's memory for this project, when it isn't the default (src/projectMemory.ts). */ memoryMiB?: number; /** Its own CPUs, swap, quick start and JIT, when they aren't the defaults (src/projectMemory.ts). */ linux?: import("./linuxConfig").ProjectLinux; /** The folder it's kept in, in All projects (src/ui/projectFolders.ts); none: the top level. */ folder?: string };

const LIST = "projects.list";
const DIR = "v0id-projects";
const LIST_LOCK = "v0id-project-list";
const lockOf = (id: string) => `v0id-project-${id}`;

const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("v0id-projects") : null;
const listeners = new Set<() => void>();
channel?.addEventListener("message", () => { for (const l of listeners) l(); });
/** Calls `listener` when another tab changes the list or opens or closes a project. */
export function onProjectsChanged(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const announce = () => channel?.postMessage({ type: "changed" });

export async function readList(): Promise<ProjectMeta[]> {
  return ((await kv.get<ProjectMeta[]>(LIST)) ?? []).map((p) => ({ ...p, rev: p.rev ?? 0 }));
}

/** Changes the list under a lock (two tabs can write it at once), then tells the other tabs. */
export async function updateList<T>(fn: (list: ProjectMeta[]) => T): Promise<T> {
  const run = async () => {
    const list = await readList();
    const out = fn(list);
    await kv.set(LIST, list);
    return out;
  };
  const out = navigator.locks ? await navigator.locks.request(LIST_LOCK, run) : await run();
  announce();
  return out;
}

export function newId() {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

// --- files --------------------------------------------------------------------------------
async function dir() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(DIR, { create: true });
}
/** One tab writes a project's file at a time, and nobody reads it meanwhile (a reload's new page, while the old one still saves). */
const filesLock = <T>(id: string, mode: LockMode, run: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request(`v0id-files-${id}`, { mode }, run) as Promise<T> : run();
export async function saveFiles(id: string, tar: Uint8Array) {
  await filesLock(id, "exclusive", async () => {
    const w = await (await (await dir()).getFileHandle(`${id}.tar`, { create: true })).createWritable();
    await w.write(tar as Uint8Array<ArrayBuffer>);
    await w.close(); // the file changes only here, whole: a tab closed mid-write keeps the last save
  });
}
/**
 * The project's saved files. Null only for one never saved (`rev` 0). Anything else that can't be
 * read throws: taken for a new project, its files would be written over with the starter's. A file
 * being replaced right now can read as missing or unreadable, so it's tried for a few seconds.
 */
export async function loadFiles(id: string, rev: number): Promise<Uint8Array | null> {
  return readSaved(() => filesLock(id, "shared", async () => {
    const f = await (await (await dir()).getFileHandle(`${id}.tar`)).getFile();
    return new Uint8Array(await f.arrayBuffer());
  }), rev);
}
export async function dropFiles(id: string) {
  await (await dir()).removeEntry(`${id}.tar`).catch(() => {});
}

// --- who has which open -------------------------------------------------------------------
let held: { id: string; release: () => void } | null = null;
/** The project this tab has open (holds), or null. */
export const heldId = () => held?.id ?? null;

/**
 * Takes the project's lock for this tab, giving up the one it held. `waitMs`: how long to wait
 * for a tab that has it (a reload: the page being replaced still holds it for a moment).
 */
export async function hold(id: string, waitMs = 0): Promise<boolean> {
  if (held?.id === id) return true;
  if (!navigator.locks) { held?.release(); held = { id, release: () => {} }; return true; }
  const got = await new Promise<(() => void) | null>((resolve) => {
    const opts: LockOptions = waitMs ? { signal: AbortSignal.timeout(waitMs) } : { ifAvailable: true };
    navigator.locks.request(lockOf(id), opts, (lock) => {
      if (!lock) { resolve(null); return; }
      return new Promise<void>((done) => resolve(done)); // held until released or the page goes
    }).catch(() => resolve(null));
  });
  if (!got) return false;
  held?.release();
  held = { id, release: got };
  try { sessionStorage.setItem("v0id.project", id); } catch {}
  announce();
  return true;
}

/** Lets go of the project this tab holds (it moved to another tab), so that tab can take it. */
export function release() {
  if (!held) return;
  held.release();
  held = null;
  try { sessionStorage.removeItem("v0id.project"); } catch {}
  announce();
}

/** Resolves true once no tab holds project `id` (at most `ms`), false if one still does. */
export async function waitFree(id: string, ms: number): Promise<boolean> {
  if (!navigator.locks) return true;
  return navigator.locks.request(lockOf(id), { signal: AbortSignal.timeout(ms) }, () => true).catch(() => false);
}

/** The projects other tabs of this browser have open. */
export async function openElsewhere(): Promise<Set<string>> {
  if (!navigator.locks?.query) return new Set();
  const q = await navigator.locks.query();
  const out = new Set<string>();
  for (const l of q.held ?? []) if (l.name?.startsWith("v0id-project-") && l.name !== LIST_LOCK) out.add(l.name.slice("v0id-project-".length));
  if (held) out.delete(held.id);
  return out;
}

/** The project this tab had open before a reload, if any. */
export function sessionProject(): string | null {
  try { return sessionStorage.getItem("v0id.project"); } catch { return null; }
}
