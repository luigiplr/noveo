// The last project here was deleted: nothing is open, and Start a project
// (StartProjectDialog.tsx) asks for the next one's stack, as the welcome does on a first visit.
import { useSyncExternalStore } from "react";
import type { ProjectKind } from "@/kinds";

/** The deleted project's stack, as the dialog's starting choice; null while a project is open. */
let after: ProjectKind | null = null;
const subs = new Set<() => void>();
const set = (v: ProjectKind | null) => { after = v; for (const s of subs) s(); };

export const askForProject = (kind: ProjectKind) => set(kind);
export const projectChosen = () => set(null);
export const useStartOver = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => after);
