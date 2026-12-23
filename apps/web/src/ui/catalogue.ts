// The model catalogue in use (src/ui/modelCatalogue.ts), from models.dev (CORS-open): fetched at
// most once a day and kept in this browser, with a pinned copy bundled for offline and a first
// visit (catalogue.json, written by `pnpm catalogue:bake`). Turn costs (src/ui/prices.ts) and
// which models count as the latest both read it.
import { useSyncExternalStore } from "react";
import { trimCatalogue, type Catalogue } from "./modelCatalogue";

const KEY = "factory.catalogue.v1";
const DAY = 24 * 60 * 60 * 1000;

let catalogue: Catalogue = {};
let fetchedAt = 0;
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { at: number; data: Catalogue } | null;
  if (saved?.data) { catalogue = saved.data; fetchedAt = saved.at; }
  localStorage.removeItem("factory.prices.v1"); // the copy before this one, which had prices only
} catch {}

const listeners = new Set<() => void>();
function replace(next: Catalogue) {
  catalogue = next;
  for (const l of listeners) l();
}

export const getCatalogue = () => catalogue;
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useCatalogue = () => useSyncExternalStore(subscribe, getCatalogue);

async function refresh() {
  try {
    // The pinned copy loads here (at boot, when idle) rather than in the app's first chunk.
    if (!Object.keys(catalogue).length) replace((await import("./catalogue.json")).default as Catalogue);
    if (Date.now() - fetchedAt < DAY) return;
    const r = await fetch("https://models.dev/api.json");
    if (!r.ok) return;
    const data = trimCatalogue(await r.json());
    fetchedAt = Date.now();
    replace(data);
    localStorage.setItem(KEY, JSON.stringify({ at: fetchedAt, data }));
  } catch {
    // Offline, or models.dev is down: the copy we have stays.
  }
}

let refreshing: Promise<void> | null = null;
/** Fetches the catalogue when the copy here is more than a day old. Safe to call often. */
export const refreshCatalogue = () => (refreshing ??= refresh().finally(() => { refreshing = null; }));
