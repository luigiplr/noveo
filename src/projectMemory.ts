// Linux's memory per project. Settings → Linux holds the default (src/linuxConfig.ts); a project
// can ask for more or less (ProjectMeta.memoryMiB), offered when its memory runs short
// (src/memoryWatch.ts). Memory is fixed when Linux starts, so the boot asks here for the
// project this tab is about to open, and a project switched to later waits for a restart.
import { useSyncExternalStore } from "react";
import { linuxConfig, MEMORY_CHOICES, type LinuxConfig } from "./linuxConfig";
import * as projects from "./projects";
import { urlProject } from "./projectUrl";

/**
 * The project a boot will open, as openAtBoot (src/linux.ts) picks it: the address's, this
 * tab's from before a reload, the one opened last, else the newest. A guess: if that one is
 * open in another tab, the boot starts a new project instead (which has the default).
 */
async function bootProject(): Promise<projects.ProjectMeta | undefined> {
  const list = await projects.readList();
  let last: string | null = null;
  try { last = JSON.parse(localStorage.getItem("factory.ui.project") ?? "null"); } catch {}
  const newest = [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id;
  const id = [urlProject(), projects.sessionProject(), last, newest].find((x) => x && list.some((p) => p.id === x));
  return list.find((p) => p.id === id);
}

const valid = (mib: number | undefined) => (mib && MEMORY_CHOICES.includes(mib) ? mib : undefined);

/** The machine to boot: the defaults, with the memory of the project this tab opens. */
export async function bootConfig(): Promise<LinuxConfig> {
  const cfg = linuxConfig();
  const own = valid((await bootProject().catch(() => undefined))?.memoryMiB);
  return own ? { ...cfg, memoryMiB: own } : cfg;
}

// The open project's own memory, for Settings and the restart prompt.
let open: { id: string; memoryMiB?: number } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

/** Reads project `id`'s memory (call it when a project opens here). */
export async function loadProjectMemory(id: string) {
  const p = (await projects.readList()).find((x) => x.id === id);
  open = { id, memoryMiB: valid(p?.memoryMiB) };
  emit();
}

/** Sets project `id`'s memory; undefined goes back to the default. Applies when Linux next starts. */
export async function setProjectMemory(id: string, memoryMiB: number | undefined) {
  await projects.updateList((list) => {
    const p = list.find((x) => x.id === id);
    if (!p) return;
    if (memoryMiB === undefined) delete p.memoryMiB;
    else p.memoryMiB = memoryMiB;
  });
  if (open?.id === id) { open = { id, memoryMiB: valid(memoryMiB) }; emit(); }
}

/** The open project and its own memory (undefined: the default). Null before one opens. */
export function useProjectMemory() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => open);
}
