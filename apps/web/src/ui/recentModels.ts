// The models picked last in the composer's model menu, newest first, across every source. Kept
// in localStorage (a source's id and a model id, never a key) so the menu's Recent row survives a reload.
import { useSyncExternalStore } from "react";

type RecentModel = { preset: string; model: string };

const KEY = "noveo.recentModels";
const MAX = 6;
const listeners = new Set<() => void>();

let recent: RecentModel[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r): r is RecentModel => typeof r?.preset === "string" && typeof r?.model === "string").slice(0, MAX) : [];
  } catch { return []; }
})();

export function pushRecentModel(preset: string, model: string) {
  if (!model) return;
  recent = [{ preset, model }, ...recent.filter((r) => r.preset !== preset || r.model !== model)].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(recent)); } catch {}
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useRecentModels = () => useSyncExternalStore(subscribe, () => recent);
