// Opening, making, renaming and deleting projects, a shared session's project, and /new and
// /clear: each one starts the views over on the project the disk now holds.
import * as linux from "@/linux";
import { kv } from "../kv";
import { installGuides } from "../fxEnvironment";
import { syncInstructions } from "@/projectInstructions";
import { loadChat } from "./chatLoad";
import { projectName } from "@/projectNames";
import { adoptNext, parkPreview, refreshTouched, show } from "./preview";
import { refreshProjects } from "./projectList";
import { askForProject } from "./startOver";
import type { ProjectKind } from "@/kinds";
import { getState, prefs, set, sleep } from "./store";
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
  void import("@/plugins/hooks").then((h) => h.notifyHook("project:open", { projectId: getState().projectId ?? "default" }));
  // Back from a WordPress project to an app that never had next dev this visit: start it now.
  if (!getState().turboReady && !linux.nextIsPaused()) void adoptNext(true);
  // next dev sees the swapped files a moment after they land: until then "/" is its 404.
  if (getState().lane === "turbo" && !linux.nextIsPaused()) {
    const until = performance.now() + 15_000;
    while (performance.now() < until) {
      const r = await linux.fetchApp("/preview", { method: "HEAD", signal: AbortSignal.timeout(5000) }).catch(() => null);
      void r?.arrayBuffer().catch(() => {});
      if (r && r.status !== 404) break;
      await sleep(400);
    }
  }
  await show("/", true);
}

export async function openProject(id: string) {
  // The open one, unless it moved to another tab and is coming back (src/ui/projectMove.ts).
  if (id === getState().projectId && linux.openProjectId() === id) return;
  const route = parkPreview();
  try {
    await linux.switchProject(id);
  } catch (e) {
    void show(route, true);
    if (e instanceof Error && e.name === "ProjectOpenElsewhereError") { set({ notice: "That project is open in another tab." }); await refreshProjects(); return; }
    throw e;
  }
  await opened();
}

export async function newProject(name: string) {
  const route = parkPreview();
  await linux.createProject(name).catch((e: unknown) => { void show(route, true); throw e; });
  await opened();
}

export async function renameProject(id: string, name: string) {
  await linux.renameProject(id, name);
  await refreshProjects();
}

export async function deleteProject(id: string) {
  // The open one: this tab moves to the latest other project here first. With none left, it lets
  // go of this one and Start a project asks for the next one's stack (StartProjectDialog.tsx).
  let last: ProjectKind | null = null;
  if (id === getState().projectId) {
    const next = [...getState().projects].filter((p) => p.id !== id && !p.elsewhere).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (next) await openProject(next.id);
    else {
      last = getState().projects.find((p) => p.id === id)?.kind ?? "next";
      stop();
      parkPreview();
      await linux.giveProjectAway();
    }
  }
  await dropProject(id);
  await refreshProjects();
  if (last) askForProject(last);
}

/** Several projects, one after another, with one refresh at the end; the open one last, as deleteProject does it. */
export async function deleteProjects(ids: string[]) {
  const open = getState().projectId;
  try { for (const id of ids) if (id !== open) await dropProject(id); } finally { await refreshProjects(); }
  if (open && ids.includes(open)) await deleteProject(open);
}

async function dropProject(id: string) {
  await linux.deleteProject(id);
  await Promise.all([kv.del(`chat.${id}.items`), kv.del(`chat.${id}.drawn`), kv.del(`chat.${id}.checkpoint`), kv.del(`chat.${id}.before`), kv.del(`chat.${id}.agent`)]);
  void import("@/store").then((s) => s.saveVersions(id, [])).catch(() => {});
  void import("../checkpoints").then((m) => m.dropCheckpoints(id)).catch(() => {});
  void import("@/envFile").then((m) => m.dropLegacyEnv(id)).catch(() => {});
  void import("@/agentMemory/store").then((m) => m.clearAgentMemories(id, "project")).catch(() => {});
  // A WordPress project's site lives in wp.noveo.dev's storage (reached only if this tab opened it).
  void import("@/wp/host").then((w) => w.forgetSite(id)).catch(() => {});
  const { clearFx } = await import("../fxHost");
  await clearFx(id);
}

/** The disk now holds another project (a shared session's, or ours again after one): the views start over on it. */
export async function openSharedProject(id: string, kind?: ProjectKind) {
  set({ projectId: id, sharedKind: kind });
  await opened();
}

// --- /new and /clear, in the Chat or the fx terminal ---------------------------------------

/** /new: a new project from the starter app, opened, with a conversation of its own. */
export async function newProjectCommand() {
  await newProject(projectName(getState().projects.map((p) => p.name)));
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
