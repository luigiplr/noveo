// The Linux tab's terminal layout, kept in dockview's own JSON (LinuxPane.tsx): groups side by
// side or stacked, each with its tabs, saved per project (prefs, localStorage) so a reload opens
// fresh shells in the same places, each in the folder it was in. Scrollback isn't kept: a shell
// is a live process in the guest, and a new one starts clean.
import type { SerializedDockview } from "dockview-react";
import { prefs } from "./factory";

/** What a tab shows: a shell (in `cwd`), the dev server's log or the boot log. */
export type Kind = "shell" | "dev" | "boot";
export type View = Exclude<Kind, "shell">;
export type Params = { kind: Kind; cwd?: string };

export const NAMES: Record<View, string> = { dev: "Dev server", boot: "Boot log" };

/** The first free shell name: Shell, then Shell 2, Shell 3… */
export function shellName(titles: Iterable<string>): string {
  const taken = new Set(titles);
  if (!taken.has("Shell")) return "Shell";
  let n = 2;
  while (taken.has(`Shell ${n}`)) n++;
  return `Shell ${n}`;
}

export const uid = () => Math.random().toString(36).slice(2, 9);

/** A tab to open in a fresh layout. */
export type Seed = { id: string; title: string; params: Params };

/** A shell, the dev server and the boot log, the shell open. */
export const freshSeeds = (): Seed[] => [
  { id: uid(), title: "Shell", params: { kind: "shell" } },
  { id: uid(), title: NAMES.dev, params: { kind: "dev" } },
  { id: uid(), title: NAMES.boot, params: { kind: "boot" } },
];

const key = (projectId: string) => `linux.dock.${projectId}`;
// Before dockview: tabs, each a tree of splits whose leaves were panes (the old termLayout.ts, v2).
const oldKey = (projectId: string) => `linux.layout.${projectId}`;
type OldLeaf = { kind: "leaf"; id: string; cwd?: string; view?: View };
type OldNode = OldLeaf | { kind: "split"; children: OldNode[] };
type OldLayout = { v?: number; tabs?: Array<{ title?: string; root?: OldNode }> };

function oldLeaves(n: OldNode | undefined): OldLeaf[] {
  if (!n || typeof n !== "object") return [];
  if (n.kind === "leaf") return typeof n.id === "string" ? [n] : [];
  return Array.isArray(n.children) ? n.children.flatMap(oldLeaves) : [];
}

/** The old layout's panes, each now a tab of its own in one group, in the folders they were in. */
function migrate(projectId: string): Seed[] | null {
  const l = prefs.get<OldLayout | null>(oldKey(projectId), null);
  if (!l || l.v !== 2 || !Array.isArray(l.tabs)) return null;
  const seeds: Seed[] = [];
  for (const t of l.tabs) {
    for (const x of oldLeaves(t?.root)) {
      const view = x.view === "dev" || x.view === "boot" ? x.view : undefined;
      if (view && seeds.some((s) => s.params.kind === view)) continue;
      const title = view ? NAMES[view] : shellName(seeds.map((s) => s.title));
      seeds.push({ id: uid(), title, params: view ? { kind: view } : { kind: "shell", ...(x.cwd ? { cwd: x.cwd } : {}) } });
    }
  }
  return seeds.length ? seeds : null;
}

/** The saved layout, or the tabs to start from when there is none. */
export function loadDock(projectId: string): { json: SerializedDockview } | { seeds: Seed[] } {
  const json = prefs.get<SerializedDockview | null>(key(projectId), null);
  if (json && typeof json === "object" && json.grid && json.panels && Object.keys(json.panels).length) return { json };
  return { seeds: migrate(projectId) ?? freshSeeds() };
}

export const saveDock = (projectId: string, json: SerializedDockview) => prefs.set(key(projectId), json);
