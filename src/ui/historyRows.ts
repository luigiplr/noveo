// The project's history as one list, for every view of it: the History panel, the Editor's
// Versions view, the banner over an older version and the chat's "Restore to here". Rows come
// from the factory's versions (git commits, and before them any versions saved in IndexedDB)
// plus the checkpoints' titles and thumbnails (checkpointList.ts). No browser APIs here, so
// scripts/history-rows.test.mjs runs it.
import type { Change } from "@/gitHistory";
import type { Checkpoint } from "./checkpointList";

export type VersionLike = { n: number; label: string; sha?: string; time?: number };

export type HistoryRow = {
  n: number;
  /** What restoreVersion takes: the commit, or `n` for a version saved before git. */
  ref: string | number;
  sha?: string;
  title: string;
  /** ms; 0 when unknown (versions saved before git have no time). */
  at: number;
  cp?: Checkpoint;
  latest: boolean;
};

/** A version's title: its checkpoint's (the prompt), else its commit subject without git in it. */
export function versionTitle(v: VersionLike, cps: Map<string, Checkpoint>): string {
  const cp = v.sha ? cps.get(v.sha) : undefined;
  if (cp) return cp.title;
  const l = v.label;
  if (l === "Start" || l === "starter app") return "Starter app";
  // Restores made before restores had titles of their own: "Restore <sha>: <subject>".
  const m = l.match(/^Restore ([0-9a-f]{7,}): (.*)$/);
  if (m) {
    const sha = m[1]!, subject = m[2]!;
    const was = [...cps.values()].find((c) => c.sha.startsWith(sha));
    return `Restored ${was?.title ?? versionTitle({ n: 0, label: subject }, cps)}`;
  }
  if (l.startsWith("Before restoring ")) return "Before a restore";
  // Work kept before a switch of direction (src/gitHistory.ts).
  if (/^Before (switching to|trying|keeping) /.test(l)) return "Edits before switching";
  return l || "Changes";
}

/** Every version, newest first, with one title, time and thumbnail each. */
export function historyRows(versions: VersionLike[], checkpoints: Checkpoint[]): HistoryRow[] {
  const cps = new Map(checkpoints.map((c) => [c.sha, c]));
  return versions.map((v, i) => {
    const cp = v.sha ? cps.get(v.sha) : undefined;
    return { n: v.n, ref: v.sha ?? v.n, sha: v.sha, title: versionTitle(v, cps), at: cp?.at ?? v.time ?? 0, cp, latest: i === versions.length - 1 };
  }).reverse();
}

/**
 * What differs between two sets of files, for versions kept as files rather than commits. Line
 * counts compare lines as multisets: exact for most edits, close for moved lines, and linear.
 */
export function mapChanges(before: Map<string, string>, after: Map<string, string>): Change[] {
  const out: Change[] = [];
  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const a = before.get(path), b = after.get(path);
    if (a === b) continue;
    const status = a === undefined ? "added" : b === undefined ? "removed" : "changed";
    const count = new Map<string, number>();
    const lines = (t?: string) => (t ? t.replace(/\n$/, "").split("\n") : []);
    for (const l of lines(a)) count.set(l, (count.get(l) ?? 0) + 1);
    let added = 0;
    for (const l of lines(b)) {
      const k = count.get(l) ?? 0;
      if (k > 0) count.set(l, k - 1);
      else added++;
    }
    let removed = 0;
    for (const k of count.values()) removed += k;
    out.push({ path, status, added, removed, binary: false });
  }
  return out;
}
