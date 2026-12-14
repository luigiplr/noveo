// Opening, making, renaming and deleting projects, a shared session's project, and /new and
// /clear: each one starts the views over on the project the disk now holds.
import * as linux from "@/linux";
import { kv } from "../kv";
import { installGuides } from "../fxEnvironment";
import { syncInstructions } from "@/projectInstructions";
import { loadChat } from "./chatLoad";
import { adoptNext, refreshTouched, show } from "./preview";
import { refreshProjects } from "./projectList";
import { getState, prefs, set } from "./store";
import { newChat, stop } from "./turn";
import { clearVersions, openHistory, snapshot } from "./versions";

/** After the guest's files changed under the views: the open project is another one. */
export const projectChanged = () => opened();
async function opened() {
  void installGuides().catch(() => {}); // the project just opened may carry the older AGENTS.md
  stop();
  clearVersions();
  prefs.set("route", "/");
  await refreshProjects();
  void syncInstructions(getState().projectId ?? "default").catch(() => {});
  set({ chatReady: false });
  await loadChat();
  await openHistory();
  set((s) => ({ viewing: null, projectRev: s.projectRev + 1, filesRev: s.filesRev + 1, buildError: null }));
  // Back from a WordPress project to an app that never had next dev this visit: start it now.
  if (!getState().turboReady && !linux.nextIsPaused()) void adoptNext(true);
  await show("/", true);
}

export async function openProject(id: string) {
  // The open one, unless it moved to another tab and is coming back (src/ui/projectMove.ts).
  if (id === getState().projectId && linux.openProjectId() === id) return;
  try {
    await linux.switchProject(id);
  } catch (e) {
    if (e instanceof Error && e.name === "ProjectOpenElsewhereError") { set({ notice: "That project is open in another tab." }); await refreshProjects(); return; }
    throw e;
  }
  await opened();
}

export async function newProject(name: string) {
  await linux.createProject(name);
  await opened();
}

export async function renameProject(id: string, name: string) {
  await linux.renameProject(id, name);
  await refreshProjects();
}

export async function deleteProject(id: string) {
  await linux.deleteProject(id);
  await Promise.all([kv.del(`chat.${id}.items`), kv.del(`chat.${id}.drawn`), kv.del(`chat.${id}.checkpoint`), kv.del(`chat.${id}.before`)]);
  void import("@/store").then((s) => s.saveVersions(id, [])).catch(() => {});
  void import("../checkpoints").then((m) => m.dropCheckpoints(id)).catch(() => {});
  void import("@/secrets").then((s) => s.dropSecrets(id)).catch(() => {});
  // A WordPress project's site lives in wp.noveo.dev's storage (reached only if this tab opened it).
  void import("@/wp/host").then((w) => w.forgetSite(id)).catch(() => {});
  const { clearFx } = await import("../fxHost");
  await clearFx(id);
  await refreshProjects();
}

/** The disk now holds another project (a shared session's, or ours again after one): the views start over on it. */
export async function openSharedProject(id: string) {
  set({ projectId: id });
  await opened();
}

// --- /new and /clear, in the Chat or the fx terminal ---------------------------------------

/** /new: a new project from the starter app, opened, with a conversation of its own. */
export async function newProjectCommand() {
  await newProject(`Project ${getState().projects.length + 1}`);
}

/** /clear asks first: ClearProjectDialog shows while this is set. */
export const requestClear = () => set({ confirmClear: true });
export const cancelClear = () => set({ confirmClear: false });

/**
 * /clear, confirmed: this project's files back to the starter app's and a new conversation. The
 * files as they were are kept first as a version ("Before /clear"), so the reset can be undone
 * from the versions; a project's own git history stays (linux.resetDisk keeps .git).
 */
export async function resetProject() {
  set({ confirmClear: false });
  stop();
  await snapshot("Before /clear");
  await linux.resetDisk();
  await linux.touchProject?.().catch(() => {});
  await newChat();
  await snapshot("Reset to the starter (/clear)");
  set((s) => ({ viewing: null, projectRev: s.projectRev + 1, filesRev: s.filesRev + 1, buildError: null }));
  refreshTouched();
  await show("/", true);
}
