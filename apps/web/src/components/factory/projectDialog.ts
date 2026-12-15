// Opening All projects without importing its dialog (which loads on first use).
export const ALL_PROJECTS_EVENT = "noveo:all-projects";
export type AllProjectsRequest = { id?: string; tab?: string };

/** Opens All projects, optionally straight to one project's settings. */
export const openAllProjects = (projectId?: string, tab = "overview") =>
  window.dispatchEvent(new CustomEvent(ALL_PROJECTS_EVENT, { detail: { id: projectId, tab } }));
