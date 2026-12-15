// The project's versions: its git commits, one per turn, and the ones saved in IndexedDB
// before git. This keeps the list, makes new versions and reads a version's files; restoring
// one moves the preview too, so that is in versionActions.ts.
import type { Source } from "@/instant";
import { listFiles, readFile } from "@/linux";
import { loadVersions, saveVersions } from "@/store";
import { getState, set } from "./store";

// --- app files: the live disk, or a saved version ---------------------------------------
// Versions are the project's git commits (src/ui/history.ts), one per turn; their files are read
// from git when one is viewed. Versions saved in IndexedDB before that (store.ts) still show,
// first, read-only; new ones are no longer written there. A disk without git keeps the old way.
export type Version = { n: number; label: string; files: Map<string, string>; sha?: string; time?: number };
let versions: Version[] = [];
export const viewingVersion = () => versions.find((v) => v.n === getState().viewing) ?? null;

async function appFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const f of await listFiles()) {
    const text = await readFile(f);
    if (text !== null) files.set(f, text);
  }
  return files;
}

export const liveSource: Source = {
  read: readFile,
  routeFiles: async () => (await listFiles()).filter((f) => f.startsWith("app/")),
};
export const versionSource = (v: Version): Source => ({
  read: async (p) => v.files.get(p) ?? (p.startsWith("node_modules/") ? readFile(p) : null),
  routeFiles: async () => [...v.files.keys()].filter((f) => f.startsWith("app/")),
});

const publishVersions = () => set({ versions: versions.map((v) => ({ n: v.n, label: v.label, sha: v.sha, time: v.time })) });

/** The versions list: the saved ones from before git, then the project's commits, oldest first. */
let legacy: Version[] = [];
async function loadVersionList() {
  const saved = await loadVersions(getState().projectId ?? "default");
  legacy = saved.map((v) => ({ n: v.n, label: v.label, files: new Map(Object.entries(v.files)) }));
  await refreshGitVersions();
}
export async function refreshGitVersions() {
  const h = await import("../history");
  const list = await h.commits().catch(() => []);
  const known = new Map(versions.filter((v) => v.sha).map((v) => [v.sha!, v.files]));
  versions = [...legacy, ...list.reverse().map((c) => ({ n: 0, label: c.subject, sha: c.sha, time: c.time, files: known.get(c.sha) ?? new Map<string, string>() }))].map((v, i) => ({ ...v, n: i + 1 }));
  publishVersions();
}

/** On opening a project: its repository (git init on first open) and its versions. */
export async function openHistory() {
  // Keys an older Noveo kept outside the project move into its .env.local (src/envFile.ts).
  void import("@/envFile").then((m) => m.adoptLegacyEnv()).catch((e) => console.warn("[factory] .env.local", e));
  // The project's database server, if it has one (src/db/guestDb.ts).
  void import("@/db/guestDb").then((m) => m.startIfUsed()).catch((e) => console.warn("[factory] database", e));
  void import("../checkpoints").then((m) => m.loadCheckpoints(getState().projectId ?? "default"));
  const git = await (await import("../history")).openRepo();
  await loadVersionList();
  if (!git) await snapshot("starter app");
}

export async function snapshot(label: string, reply = "") {
  const h = await import("../history");
  if (await h.hasRepo()) {
    const commit = await h.commitTurn(label, reply).catch((e) => { console.warn("[factory] could not commit the turn", e); return null; });
    await refreshGitVersions();
    return commit;
  }
  const files = await appFiles();
  const prev = versions.at(-1);
  if (prev && prev.files.size === files.size && [...files].every(([k, v]) => prev.files.get(k) === v)) return;
  versions.push({ n: versions.length + 1, label, files });
  publishVersions();
  void saveVersions(getState().projectId ?? "default", versions.map((v) => ({ n: v.n, label: v.label, files: Object.fromEntries(v.files) })));
  return null;
}

/** The Versions view's "Save version": the hand edits since the last turn, as a version. */
export async function saveVersion(label: string) {
  const commit = await snapshot(label);
  if (commit) void (await import("../checkpoints")).checkpointTurn(getState().projectId ?? "default", commit.sha, label);
  return commit;
}

/**
 * Puts the project's files back as they were at a version, as a new commit of its own: `ref` is

/** A version's files (read from git the first time). */
export async function versionFiles(n: number): Promise<Map<string, string>> {
  const v = versions.find((x) => x.n === n);
  if (!v) return new Map();
  if (v.sha && !v.files.size) v.files = await (await import("../history")).filesAt(v.sha);
  return v.files;
}

/** The live disk's app files, for comparing a version saved before git with now. */
export const liveFiles = () => appFiles();

/** The files the Files tab shows: the version being viewed, or the live disk. */
export async function filesForView(): Promise<{ list: string[]; read: (p: string) => Promise<string | null> }> {
  const v = viewingVersion();
  if (v) return { list: [...v.files.keys()].sort(), read: async (p) => v.files.get(p) ?? null };
  if (!getState().linuxReady) return { list: [], read: async () => null };
  return { list: await listFiles(), read: readFile };
}

/** A version by its number, or by its commit when `ref` is a string. */
export const findVersion = (ref: string | number) => versions.find((x) => (typeof ref === "number" ? x.n === ref : x.sha === ref));
/** The newest version's number (the live one), if any. */
export const newestVersion = () => versions.at(-1)?.n;
export const versionCount = () => versions.length;
/** Another project opened: its versions are read again (openHistory). */
export function clearVersions() {
  versions = [];
  publishVersions();
}
