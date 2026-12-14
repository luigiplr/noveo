// The model list a source offers, shared by Settings → Model and the composer's model menu.
// One request per source per page load, kept in memory and in localStorage (model ids only,
// never a key), so the composer can show the real list as soon as it opens.
import { useEffect, useSyncExternalStore } from "react";
import { fetchModels, problems, type ModelSettings } from "./settings";
import { modelFetch } from "./modelNetwork";

const STORE = "factory.modelLists.v1";
type Lists = Record<string, string[]>;

/** Which list a setting reads: the source and where it points, not its key. */
const keyOf = (s: Pick<ModelSettings, "preset" | "baseUrl">) => `${s.preset} ${s.baseUrl.replace(/\/+$/, "")}`;

let lists: Lists = (() => {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {}; } catch { return {}; }
})();
const listeners = new Set<() => void>();
/** Sources already asked this page load (a request in flight or done), so the composer asks once. */
const asked = new Map<string, Promise<string[]>>();

function remember(key: string, ids: string[]) {
  lists = { ...lists, [key]: ids };
  try { localStorage.setItem(STORE, JSON.stringify(lists)); } catch {}
  for (const l of listeners) l();
}

/** The source's model ids as last loaded, or null when none has loaded yet. */
export const knownModels = (s: Pick<ModelSettings, "preset" | "baseUrl">): string[] | null => lists[keyOf(s)] ?? null;

/** The source's model ids from its own API. Anthropic keys go through the key check, which names what is wrong. */
export async function listModels(s: ModelSettings): Promise<string[]> {
  let ids: string[];
  if (s.preset === "anthropic") {
    const { checkAnthropicKey } = await import("./oauth/anthropic");
    const check = await checkAnthropicKey(s.apiKey.trim(), undefined, await modelFetch(s));
    if (!check.ok) throw new Error(check.reason);
    ids = check.models;
  } else {
    ids = await fetchModels(s);
  }
  const key = keyOf(s);
  if (ids.length) remember(key, ids);
  asked.set(key, Promise.resolve(ids));
  return ids;
}

/** Loads the list once per page load, quietly: a failure keeps the last list (or none) and lets a later mount ask again. */
function ensure(s: ModelSettings) {
  const key = keyOf(s);
  if (asked.has(key)) return;
  const p = listModels(s).catch(() => { asked.delete(key); return lists[key] ?? []; });
  asked.set(key, p);
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/**
 * The models the source offers, or null until a list has loaded (or when it can't).
 * Only asks when the source is ready to answer (signed in, key set), so no request goes out half-configured.
 */
export function useModelList(s: ModelSettings, enabled = true): string[] | null {
  const key = keyOf(s);
  const ids = useSyncExternalStore(subscribe, () => lists[key] ?? null);
  const ready = enabled && !s.unset && !problems(s).some((p) => p.level === "error");
  useEffect(() => {
    // `ready` is worked out on each render, so a sign-in that finishes later still triggers the load.
    if (ready) ensure(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);
  return ids;
}
