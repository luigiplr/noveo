// What the package dialogs show, kept outside React so the top bar, Settings, an install link
// and a toast can open them: the Packages dialog (the gallery, or one package's page with its
// permission sheet) and the review of an update that asks for more. Installed packages and the
// hub index are read through hooks here too, so every surface sees the same list.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { PartKind } from "./manifest";
import type { IndexEntry } from "./hubIndex";
import type { InstalledPlugin } from "./store";

/** The gallery's left rail: a part kind, or the person's own packages. */
export type Shelf = "all" | PartKind | "installed" | "updates";

export type PluginsView =
  | { kind: "gallery"; shelf?: Shelf }
  /** One package: by its id (npm:name, git:github.com/o/r) or any spec an install link carried. */
  | { kind: "package"; spec: string; install?: boolean };

type State = { open: boolean; view: PluginsView; review: string | null };

let state: State = { open: false, view: { kind: "gallery" }, review: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const openPlugins = (view: PluginsView = { kind: "gallery" }) => set({ open: true, view });
export const closePlugins = () => set({ open: false });
export const showPluginsView = (view: PluginsView) => set({ view });
export const usePluginsDialog = () => useSyncExternalStore(subscribe, () => state);

/** Opens the review of a pending update (one that asks for more than was granted). */
export const reviewUpdate = (id: string | null) => set({ review: id });

// --- installed ---------------------------------------------------------------------------------

let installed: InstalledPlugin[] | null = null;
let watching: Promise<void> | null = null;
const instListeners = new Set<() => void>();

function watchInstalled() {
  return (watching ??= (async () => {
    const { pluginStore } = await import("./store");
    const store = await pluginStore();
    const read = async () => { installed = await store.list(); for (const l of instListeners) l(); };
    store.subscribe(() => void read());
    await read();
  })().catch((e) => { console.warn("[ext] installed packages:", (e as Error).message); installed = []; for (const l of instListeners) l(); }));
}

/** Installed packages, live; null until the list has loaded. */
export function useInstalled(): InstalledPlugin[] | null {
  useEffect(() => void watchInstalled(), []);
  return useSyncExternalStore((l) => (instListeners.add(l), () => void instListeners.delete(l)), () => installed);
}

// --- the hub index -----------------------------------------------------------------------------

type Hub = { entries: IndexEntry[] | null; error: string | null };
let hub: Hub = { entries: null, error: null };
let hubLoad: Promise<void> | null = null;
const hubListeners = new Set<() => void>();
const setHub = (h: Hub) => { hub = h; for (const l of hubListeners) l(); };

/** Loads the hub's index once per page (a few thousand entries at most), or again after a failure. */
export function loadHub(retry = false) {
  if (retry && hub.error) { hubLoad = null; setHub({ entries: null, error: null }); }
  return (hubLoad ??= (async () => {
    try {
      const [{ loadIndex }, { netFetch }] = await Promise.all([import("./hubIndex"), import("@/net")]);
      setHub({ entries: (await loadIndex({ fetch: netFetch })).entries, error: null });
    } catch (e) {
      setHub({ entries: null, error: (e as Error).message || "The plugin index didn't load." });
    }
  })());
}

/** The hub's index outside React (the agent's find_plugins): loads it once, then reads it. */
export async function hubIndex(): Promise<IndexEntry[]> {
  if (hub.error) await loadHub(true);
  else await loadHub();
  if (!hub.entries) throw new Error(hub.error ?? "The plugin index didn't load.");
  return hub.entries;
}

/** The hub's index, loaded on first use; `idle`: not until the page is idle (the top bar, at boot). */
export function useHub(idle = false): Hub {
  useEffect(() => {
    if (!idle) return void loadHub();
    const ric = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 3000));
    const id = ric(() => void loadHub(), { timeout: 8000 });
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(id);
  }, [idle]);
  return useSyncExternalStore((l) => (hubListeners.add(l), () => void hubListeners.delete(l)), () => hub);
}

/** A value from a promise, for a component that shows something once it has loaded. */
export function usePromise<T>(make: () => Promise<T>, deps: unknown[]): { value: T | null; error: string | null; loading: boolean } {
  const [s, setS] = useState<{ deps: unknown[]; value: T | null; error: string | null; loading: boolean }>({ deps, value: null, error: null, loading: true });
  // New deps: loading again, from this render on.
  if (s.deps.length !== deps.length || s.deps.some((d, i) => !Object.is(d, deps[i]))) setS({ deps, value: null, error: null, loading: true });
  // The caller's deps, passed through as with useEffect.
  /* oxlint-disable react/exhaustive-deps */
  useEffect(() => {
    let live = true;
    make().then((value) => live && setS({ deps, value, error: null, loading: false }), (e) => live && setS({ deps, value: null, error: (e as Error).message, loading: false }));
    return () => { live = false; };
  }, deps);
  /* oxlint-enable react/exhaustive-deps */
  return s;
}
