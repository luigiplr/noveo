// Folders in All projects: a name on each project that's in one (ProjectMeta.folder), plus the
// list of folders, so an empty one stays until it's deleted. One level, no folders in folders.
// Deleting a folder keeps its projects: they go back to the top level. The list is kept in this
// browser's kv store; another tab sees a project's folder at once (the project list announces
// changes), and a new empty folder the next time it reads the list.
import { useSyncExternalStore } from "react";
import { updateList } from "@/projects";
import { kv } from "./kv";
import { getState, onFactory, refreshProjects } from "./factory";

const KEY = "projects.folders";
let folders: string[] = [];
const listeners = new Set<() => void>();
const set = (next: string[]) => { folders = next; for (const l of listeners) l(); };
void kv.get<string[]>(KEY).then((v) => { if (Array.isArray(v)) set(merge(v)); }).catch(() => {});
// A folder a project names is a folder, even one this tab hasn't heard of.
onFactory(() => { const next = merge(folders); if (next.length !== folders.length) set(next); });

/** The kept list plus any folder a project names, in the order they were made, then by name. */
function merge(list: string[]): string[] {
  const out = [...list];
  for (const p of getState().projects) if (p.folder && !out.includes(p.folder)) out.push(p.folder);
  return out;
}
const save = (next: string[]) => { set(next); void kv.set(KEY, next).catch(() => {}); };
const clean = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, 60);

export const listFolders = () => folders;
export const useFolders = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => folders);

/** A new folder (its name made unique), with `ids` moved into it. Returns its name. */
export async function createFolder(name: string, ids: string[] = []): Promise<string> {
  const base = clean(name) || "New folder";
  let n = 1, final = base;
  while (folders.some((f) => f.toLowerCase() === final.toLowerCase())) final = `${base} ${++n}`;
  save([...folders, final]);
  if (ids.length) await moveToFolder(ids, final);
  return final;
}

/** Puts `ids` in `folder`, or (null) back at the top level. */
export async function moveToFolder(ids: string[], folder: string | null) {
  const want = new Set(ids);
  await updateList((list) => {
    for (const p of list) if (want.has(p.id)) { if (folder) p.folder = folder; else delete p.folder; }
  });
  await refreshProjects();
}

export async function renameFolder(from: string, to: string) {
  const name = clean(to);
  if (!name || name === from || folders.some((f) => f !== from && f.toLowerCase() === name.toLowerCase())) return;
  save(folders.map((f) => (f === from ? name : f)));
  await updateList((list) => { for (const p of list) if (p.folder === from) p.folder = name; });
  await refreshProjects();
}

/** Deletes the folder, not its projects: they go back to the top level. */
export async function deleteFolder(name: string) {
  save(folders.filter((f) => f !== name));
  await updateList((list) => { for (const p of list) if (p.folder === name) delete p.folder; });
  await refreshProjects();
}
