// The first visit's project, as the welcome's "What are we building today?" chose it
// (WelcomeDialog.tsx). Linux opens a Next.js "My app" while the welcome shows; another choice
// makes that kind's project once Linux is up and lets the untouched "My app" go, so the visitor
// starts in what they asked for with nothing left over.
import type { ProjectKind } from "@/kinds";
import { deleteProject, getState, linuxReady, onFactory } from "./factory";
import { createProjectOfKind } from "./projectOfKind";

/** Resolves once the open project is known to be touched or not (the factory diffs it after boot). */
function touchedKnown(): Promise<void> {
  if (getState().touchedKnown) return Promise.resolve();
  return new Promise((resolve) => {
    const off = onFactory(() => { if (getState().touchedKnown) { off(); resolve(); } });
  });
}

/** The project Linux opened is still the starter: nothing written, nothing asked, no versions. */
function untouched(): boolean {
  const s = getState();
  return !s.projectTouched && s.versions.length <= 1 && !s.chat.some((c) => c.kind === "user");
}

let started = false;

/**
 * Opens a new project of `kind` once Linux is up: the welcome always ends in a fresh project of
 * the stack picked. The starter "My app" is that project when it's a Next.js app nobody has
 * used; otherwise it goes once the new one is open (if unused), or stays (if used).
 */
export async function startFirstProject(kind: ProjectKind): Promise<void> {
  if (started) return;
  started = true;
  await linuxReady;
  const starter = getState().projectId;
  // Read before the switch: the factory's state describes whichever project is open.
  await touchedKnown();
  const unused = untouched();
  const starterKind = getState().projects.find((p) => p.id === starter)?.kind ?? "next";
  if (kind === "next" && unused && starterKind === "next") return;
  const id = await createProjectOfKind(kind);
  if (!starter || starter === id) return;
  // Only a starter nobody has used goes; anything else stays in the project list.
  if (unused) await deleteProject(starter).catch((e) => console.warn("[welcome] kept the starter project", e));
}
