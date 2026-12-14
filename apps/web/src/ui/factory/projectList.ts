// The projects on the guest's disk, as the project switcher lists them: read again when this
// tab or another one changes them.
import * as linux from "@/linux";
import { showProjectInUrl } from "@/projectUrl";
import { getState, prefs, set } from "./store";


// Another tab opened, closed, made, renamed or deleted a project: the list here follows.
void import("@/projects").then(({ onProjectsChanged }) => onProjectsChanged(() => { if (getState().phase !== "booting") void refreshProjects(); }));

export async function refreshProjects() {
  try {
    const projects = linux.listProjects ? await linux.listProjects() : [];
    set({ projects, projectId: projects.find((p) => p.current)?.id ?? getState().projectId ?? "default" });
    prefs.set("project", getState().projectId);
    showProjectInUrl(projects.some((p) => p.id === getState().projectId) ? getState().projectId : null);
    prefs.set("projects", projects);
  } catch (e) {
    console.warn("[factory] projects", e);
    set({ projectId: getState().projectId ?? "default" });
  }
}
