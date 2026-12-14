// The project's git history (src/gitHistory.ts) on the guest's git, in the app folder.
import { APP_DIR, guestExec, readFile, writeFile } from "@/linux";
import * as g from "@/gitHistory";

const dec = new TextDecoder();
export const gitHost: g.GitHost = {
  async git(args, input) {
    // The app folder may belong to another user than the one exec runs as: git trusts it anyway.
    const r = await guestExec("git", ["-c", "safe.directory=*", ...args], { cwd: APP_DIR, timeoutMs: 60_000, ...(input !== undefined ? { input } : {}) });
    return { code: r.exitCode ?? 1, stdout: r.stdout, stderr: dec.decode(r.stderr) };
  },
  read: readFile,
  write: writeFile,
};

/** Whether the open project has a repository (false on a disk without git): set by openRepo. */
let usable: Promise<boolean> = Promise.resolve(false);
/** One git command at a time: a commit and an agent's diff never race for the index lock. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

/** On opening a project: git init and a first commit if needed. */
export function openRepo(): Promise<boolean> {
  usable = serial(() => g.ensureRepo(gitHost)).catch((e) => { console.warn("[history] no git history for this project:", e); return false; });
  return usable;
}
export const hasRepo = () => usable;

/** After a turn: one commit with the turn's summary, or null when nothing changed. */
export async function commitTurn(prompt: string, reply: string) {
  if (!(await usable)) return null;
  return serial(() => g.commitAll(gitHost, g.turnMessage(prompt, reply)));
}

export const commits = async (n = 100) => ((await usable) ? serial(() => g.log(gitHost, n)) : []);
export const filesAt = (ref: string) => serial(() => g.filesAt(gitHost, ref));
export const diffSince = (opts: Parameters<typeof g.diffSince>[1]) => serial(() => g.diffSince(gitHost, opts));
export const restoreTo = (ref: string, message?: string) => serial(() => g.restore(gitHost, ref, message));
export const changesIn = async (ref: string | null) => ((await usable) ? serial(() => g.changesIn(gitHost, ref)) : []);
export const changesSince = (ref: string) => serial(() => g.changesSince(gitHost, ref));
/** Commits whatever changed under `message`; null when nothing did or there is no repository. */
export const commitAs = async (message: string) => ((await usable) ? serial(() => g.commitAll(gitHost, message)) : null);
export const sidesOf = (ref: string | null, path: string) => serial(() => g.sidesOf(gitHost, ref, path));
// Directions (branches): src/ui/directions.ts decides when they may change.
export const directions = async () => ((await usable) ? serial(() => g.directions(gitHost)) : []);
export const startDirection = (ref: string, label?: string) => serial(() => g.startDirection(gitHost, ref, label));
export const switchDirection = (name: string) => serial(() => g.switchDirection(gitHost, name));
export const renameDirection = (name: string, label: string) => serial(() => g.renameDirection(gitHost, name, label));
export const removeDirection = (name: string) => serial(() => g.removeDirection(gitHost, name));
export const keepDirection = (name: string) => serial(() => g.keepDirection(gitHost, name));
export const compareDirections = (a: string, b: string) => serial(() => g.compareDirections(gitHost, a, b));
export const sidesBetween = (a: string, b: string, path: string) => serial(() => g.sidesBetween(gitHost, a, b, path));
/** A commit's size for the History panel: files and lines it changed. */
export async function statOf(ref: string) {
  const c = await changesIn(ref);
  return { files: c.length, added: c.reduce((n, x) => n + x.added, 0), removed: c.reduce((n, x) => n + x.removed, 0) };
}
