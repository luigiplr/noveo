// Which project-source dialog is open (GitHub account, import from GitHub, push, import a
// folder), so the project menu, Settings and the Files pane can each open one.
import { useSyncExternalStore } from "react";
import type { Picked, ImportedRepo } from "@/importDir";
import type { RepoPath } from "@/githubRepo";

export type SourceDialog =
  | { kind: "github" }
  | { kind: "import-github"; repo?: RepoPath; result?: ImportedRepo }
  | { kind: "push" }
  | { kind: "folder"; picked?: Picked }
  | null;

let current: SourceDialog = null;
const listeners = new Set<() => void>();
export function openSource(d: SourceDialog) {
  current = d;
  for (const l of listeners) l();
}
export const useSourceDialog = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => current, () => null);
