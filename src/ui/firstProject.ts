// The first visit's project, as the welcome's "What are you building?" chose it
// (WelcomeDialog.tsx). Linux opens a Next.js "My app" while the welcome shows; another choice
// makes that kind's project once Linux is up and lets the untouched "My app" go, so the visitor
// starts in what they asked for with nothing left over.
import type { ProjectKind } from "@/kinds";
import { isFrameworkKind } from "@/frameworks";
import { deleteProject, getState, linuxReady, onFactory } from "./factory";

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

/** Opens a project of `kind` in place of the starter "My app" (Next.js needs nothing: it is the starter). */
export async function startFirstProject(kind: ProjectKind): Promise<void> {
  if (started || kind === "next") return;
  started = true;
  await linuxReady;
  const starter = getState().projectId;
  // Read before the switch: the factory's state describes whichever project is open.
  await touchedKnown();
  const unused = untouched();
  let id: string;
  if (kind === "wordpress") {
    const { createWordPressProject } = await import("@/wp/actions");
    id = await createWordPressProject("My site", "plugin");
  } else if (isFrameworkKind(kind)) {
    const { createFrameworkProject } = await import("@/frameworkProject");
    id = await createFrameworkProject("My app", kind);
  } else return;
  if (!starter || starter === id) return;
  // Only a starter nobody has used goes; anything else stays in the project list.
  if (unused) await deleteProject(starter).catch((e) => console.warn("[welcome] kept the starter project", e));
}
