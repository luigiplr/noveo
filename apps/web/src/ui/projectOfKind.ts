// A new project of a stack, opened: the welcome's first project (firstProject.ts) and Start a
// project after the last one was deleted (StartProjectDialog.tsx).
import type { ProjectKind } from "@/kinds";
import { projectName } from "@/projectNames";
import { isFrameworkKind } from "@/frameworks";
import { getState, newProject } from "./factory";

/** Makes and opens a project of `kind` (a WordPress one starts as an empty site) and returns its id. */
export async function createProjectOfKind(kind: ProjectKind): Promise<string> {
  const name = projectName(getState().projects.map((p) => p.name));
  if (kind === "wordpress") {
    const { createWordPressProject } = await import("@/wp/actions");
    return createWordPressProject(name, "empty");
  }
  if (isFrameworkKind(kind)) {
    const { createFrameworkProject } = await import("@/frameworkProject");
    return createFrameworkProject(name, kind);
  }
  await newProject(name);
  return getState().projectId ?? "";
}
