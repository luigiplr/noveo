// Restoring and viewing versions, and files that git put in place: these move the preview, so
// they sit above it (versions.ts keeps the list).
import { exec, listFiles, readFile, writeFile } from "@/linux";
import { changed, show } from "./preview";
import { getState, set } from "./store";
import { findVersion, newestVersion, refreshGitVersions, snapshot, versionFiles } from "./versions";

/**
 * Puts the project's files back as they were at a version, as a new commit of its own: `ref` is
 * a commit, or the number of a version saved before git (its files are written back).
 */
export async function restoreVersion(ref: string | number, title?: string) {
  if (getState().busy || restoring) throw new Error("Wait for the agent to finish.");
  const v = findVersion(ref);
  if (!v) throw new Error("That version is gone.");
  title ??= (await import("../checkpoints")).versionTitleOf(ref);
  restoring = true;
  set({ viewing: null });
  try {
    const h = await import("../history");
    const label = `Restored ${title}`;
    const r = v.sha ? await h.restoreTo(v.sha, label) : await restoreFiles(v.files, title, label);
    await refreshGitVersions();
    // The same as a write: the saved copy follows (touchProject) and the preview rebuilds.
    if (r.changed.length) {
      changed();
      restoredNote = `(The user restored the app's files to "${title}"${v.sha ? ` (${v.sha.slice(0, 7)})` : ""}. Read a file again before editing it.)`;
    } else void show();
    if (r.commit) void (await import("../checkpoints")).checkpointTurn(getState().projectId ?? "default", r.commit.sha, label);
    return r;
  } finally {
    restoring = false;
  }
}

/** A version saved before git, back on disk: its files written, the ones it lacked removed, then a commit. */
async function restoreFiles(files: Map<string, string>, title: string, label: string) {
  const h = await import("../history");
  const { withIgnores } = await import("@/gitHistory");
  // Work not yet committed is kept first, so this can be undone like any restore.
  await h.commitAs(`Before restoring ${title}`);
  const now = await listFiles();
  // .gitignore stays: without it node_modules would land in the history.
  const gone = now.filter((p) => !files.has(p) && p !== ".gitignore");
  if (gone.length) await exec(`rm -f -- ${gone.map((p) => `'${p.replace(/'/g, "'\\''")}'`).join(" ")}`, 30_000);
  const changed = [...gone];
  for (const [p, text] of files) {
    const want = p === ".gitignore" ? (withIgnores(text) ?? text) : text;
    if ((await readFile(p)) === want) continue;
    await writeFile(p, want);
    changed.push(p);
  }
  if (await h.hasRepo()) return { commit: await h.commitAs(label), changed };
  await snapshot(label);
  return { commit: null, changed };
}
let restoring = false;
/** Told to the agent with the next prompt after a restore from the History panel. */
let restoredNote = "";

/** After git put other files in place (a switch of direction, src/ui/directions.ts): the versions and the preview follow. */
export async function filesSwitched(count: number, note = "") {
  set({ viewing: null });
  await refreshGitVersions();
  if (count) changed(); else void show();
  if (note) restoredNote = note;
}

/** Views a saved version (null: the live files). The newest version is the live one. */
export async function viewVersion(n: number | null) {
  const live = n === null || n === newestVersion();
  if (!live) await versionFiles(n);
  set({ viewing: live ? null : n });
  void show();
}


/** The note about a restore for the next prompt, once: it is cleared as it is taken. */
export function takeRestoredNote() {
  const note = restoredNote;
  restoredNote = "";
  return note;
}
