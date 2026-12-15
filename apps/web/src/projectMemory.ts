// Linux's settings per project. Settings → Linux holds the defaults (src/linuxConfig.ts); a project
// can ask for more or less memory (ProjectMeta.memoryMiB, offered when its memory runs short,
// src/memoryWatch.ts) and its own CPUs, swap, quick start and JIT (ProjectMeta.linux). The machine
// is fixed when Linux starts, so the boot asks here for the project this tab is about to open, and
// a project switched to later waits for a restart.
import { useSyncExternalStore } from "react";
import { linuxConfig, machineFor, MEMORY_CHOICES, projectLinuxOf, type LinuxConfig, type ProjectLinux } from "./linuxConfig";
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

/** The machine to boot: the defaults, with the own settings of the project this tab opens. */
export async function bootConfig(): Promise<LinuxConfig> {
  return machineFor(linuxConfig(), await bootProject().catch(() => undefined));
}

// The open project's own settings, for Settings and the restart prompt. (The file and these names
// say "memory" because memory came first; they cover all of the project's Linux settings now.)
let open: { id: string; memoryMiB?: number; linux: ProjectLinux } | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

/** Reads project `id`'s own memory and Linux settings (call it when a project opens here). */
export async function loadProjectMemory(id: string) {
  const p = (await projects.readList()).find((x) => x.id === id);
  open = { id, memoryMiB: valid(p?.memoryMiB), linux: projectLinuxOf(p?.linux) };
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
  if (open?.id === id) { open = { ...open, memoryMiB: valid(memoryMiB) }; emit(); }
}

/** Sets project `id`'s own CPUs, swap, quick start or JIT; a key set to undefined goes back to the default. */
export async function setProjectLinux(id: string, patch: { [K in keyof ProjectLinux]?: ProjectLinux[K] | undefined }) {
  let next: ProjectLinux = {};
  await projects.updateList((list) => {
    const p = list.find((x) => x.id === id);
    if (!p) return;
    next = { ...projectLinuxOf(p.linux) };
    for (const [k, v] of Object.entries(patch) as Array<[keyof ProjectLinux, unknown]>) {
      if (v === undefined) delete next[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    next = projectLinuxOf(next);
    if (Object.keys(next).length) p.linux = next;
    else delete p.linux;
  });
  if (open?.id === id) { open = { ...open, linux: next }; emit(); }
}

/** The open project and its own memory and settings (left out: the default). Null before one opens. */
export function useProjectMemory() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => open);
}
