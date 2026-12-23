// The model list a source offers, shared by Settings → Model and the composer's model menu.
// One request per source per page load, kept in memory and in localStorage (model ids only,
// never a key), so the composer can show the real list as soon as it opens.
import { useEffect, useSyncExternalStore } from "react";
import { fetchModels, problems, type ModelSettings } from "./settings";
import { modelFetch } from "./modelNetwork";
import { apertureModelIds } from "./apertureModels";

const STORE = "factory.modelLists.v1";
type Lists = Record<string, string[]>;

/** Which list a setting reads: the source and where it points, not its key. */
const keyOf = (s: Pick<ModelSettings, "preset" | "baseUrl">) => `${s.preset} ${s.baseUrl.replace(/\/+$/, "")}`;

let lists: Lists = (() => {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {}; } catch { return {}; }
})();
const listeners = new Set<() => void>();
/** Sources already asked this page load (a request in flight or done), so the composer asks once. */
const asked = new Map<string, { at: number; ids: Promise<string[]> }>();
/** How long a list counts as current, so a tab left open finds new models too. */
const FRESH_MS = 60 * 60 * 1000;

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
    if (s.preset === "aperture") ids = apertureModelIds(ids);
  }
  const key = keyOf(s);
  if (ids.length) remember(key, ids);
  asked.set(key, { at: Date.now(), ids: Promise.resolve(ids) });
  return ids;
}

/**
 * Sources whose last ask this page load came back with nothing: an error, an empty list or no
 * answer in time (Aperture from the browser without the Relay, say). In memory only, so the menu
 * says so instead of "Loading" for good; the next ask clears it.
 */
let failed: Record<string, true> = {};
function setFailed(key: string, on: boolean) {
  if (!!failed[key] === on) return;
  const next = { ...failed };
  if (on) next[key] = true; else delete next[key];
  failed = next;
  for (const l of listeners) l();
}
/** How long a source has to answer before the menu stops saying it's loading (a late answer still counts). */
const ANSWER_MS = 20_000;

/** Loads the list once an hour, quietly: a failure keeps the last list (or none) and lets a later mount ask again. */
function ensure(s: ModelSettings) {
  const key = keyOf(s);
  if (Date.now() - (asked.get(key)?.at ?? 0) < FRESH_MS) return;
  setFailed(key, false);
  const late = setTimeout(() => setFailed(key, true), ANSWER_MS);
  const p = listModels(s).then(
    (ids) => { clearTimeout(late); setFailed(key, !ids.length); return ids; },
    () => { clearTimeout(late); asked.delete(key); setFailed(key, true); return lists[key] ?? []; },
  );
  asked.set(key, { at: Date.now(), ids: p });
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Several sources' lists at once (the model menu's), each loading once it can answer. */
export function useModelLists(sources: ModelSettings[]): (string[] | null)[] {
  const all = useSyncExternalStore(subscribe, () => lists);
  const keys = sources.map(keyOf).join("\n");
  useEffect(() => {
    for (const s of sources) if (!s.unset && !problems(s).some((p) => p.level === "error")) ensure(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
  // A list kept before Aperture's ids were mapped on load is mapped here (it's the same either way).
  return sources.map((s) => {
    const ids = all[keyOf(s)] ?? null;
    return ids && s.preset === "aperture" ? apertureModelIds(ids) : ids;
  });
}

/**
 * Which of these sources can't give a list right now: set up wrong (nothing is asked), or the last
 * ask failed, came back empty or hasn't answered in time. The menu says so in place of "Loading".
 */
export function useModelListsFailed(sources: ModelSettings[]): boolean[] {
  const now = useSyncExternalStore(subscribe, () => failed);
  return sources.map((s) => problems(s).some((p) => p.level === "error") || !!now[keyOf(s)]);
}
