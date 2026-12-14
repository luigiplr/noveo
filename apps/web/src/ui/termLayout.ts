// The Linux tab's terminal layout: shells as tabs, each tab a tree of splits whose leaves are
// shells. Pure functions over a plain object, saved per project (prefs, localStorage) so a
// reload opens fresh shells in the same tabs, splits and sizes, each in the folder it was in.
// Scrollback isn't kept: a shell is a live process in the guest, and a new one starts clean.
import { prefs } from "./factory";

export type Dir = "row" | "col"; // row: side by side (split right); col: stacked (split down)
/** A pane: a shell (in `cwd`), the dev server's log (`view: "dev"`) or the boot log (`"boot"`). */
export type View = "dev" | "boot";
export type Leaf = { kind: "leaf"; id: string; cwd?: string; view?: View };
type Split = { kind: "split"; id: string; dir: Dir; children: Node[]; sizes: number[] };
export type Node = Leaf | Split;
type Tab = { id: string; title: string; root: Node; focus: string };
/** The terminal's tabs (tmux's windows, for the Ctrl-b keys); `v` marks the layout's shape (older ones start over). */
export type Layout = { v?: 2; tabs: Tab[]; active: string | null };

const uid = () => Math.random().toString(36).slice(2, 9);
const leaf = (cwd?: string, view?: View): Leaf => ({ kind: "leaf", id: uid(), ...(cwd ? { cwd } : {}), ...(view ? { view } : {}) });

export function leaves(n: Node): Leaf[] {
  return n.kind === "leaf" ? [n] : n.children.flatMap(leaves);
}

/** A shell, the dev server and the boot log, the shell open. */
function newLayout(): Layout {
  const l = addTab(addTab(addTab({ v: 2, tabs: [], active: null }), undefined, "dev"), undefined, "boot");
  return { ...l, active: l.tabs[0]!.id };
}

const NAMES: Record<View, string> = { dev: "Dev server", boot: "Boot log" };

/** The first free shell name: Shell, then Shell 2, Shell 3… */
function shellName(tabs: Tab[]): string {
  const taken = new Set(tabs.map((t) => t.title));
  if (!taken.has("Shell")) return "Shell";
  let n = 2;
  while (taken.has(`Shell ${n}`)) n++;
  return `Shell ${n}`;
}

/** A new tab, named after what runs in it. */
export function addTab(l: Layout, cwd?: string, view?: View): Layout {
  const root = leaf(cwd, view);
  const tab: Tab = { id: uid(), title: view ? NAMES[view] : shellName(l.tabs), root, focus: root.id };
  return { ...l, tabs: [...l.tabs, tab], active: tab.id };
}

// Names saved before the tabs moved to the top were tmux's: shell, dev, boot.
const OLD_NAMES: Record<string, string> = { shell: "Shell", dev: NAMES.dev, boot: NAMES.boot };

export function closeTab(l: Layout, tabId: string): Layout {
  const i = l.tabs.findIndex((t) => t.id === tabId);
  if (i < 0) return l;
  const tabs = l.tabs.filter((t) => t.id !== tabId);
  const active = l.active === tabId ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : l.active;
  return { ...l, tabs, active };
}

const mapTab = (l: Layout, tabId: string, f: (t: Tab) => Tab): Layout => ({ ...l, tabs: l.tabs.map((t) => (t.id === tabId ? f(t) : t)) });

export const renameTab = (l: Layout, tabId: string, title: string) => mapTab(l, tabId, (t) => ({ ...t, title: title.trim() || t.title }));
export const focusLeaf = (l: Layout, tabId: string, leafId: string) =>
  l.tabs.some((t) => t.id === tabId && t.focus === leafId) ? l : mapTab(l, tabId, (t) => ({ ...t, focus: leafId }));

/** Splits `leafId` in two along `dir`; the new shell starts in `cwd` (or shows the dev server) and takes the focus. */
export function splitLeaf(l: Layout, tabId: string, leafId: string, dir: Dir, cwd?: string, view?: View): Layout {
  const fresh = leaf(view ? undefined : cwd, view);
  const go = (n: Node): Node => {
    if (n.kind === "leaf") return n.id === leafId ? { kind: "split", id: uid(), dir, children: [n, fresh], sizes: [50, 50] } : n;
    const i = n.children.findIndex((c) => c.kind === "leaf" && c.id === leafId);
    if (i >= 0 && n.dir === dir) {
      // Same direction: a sibling, sharing the space the split shell had.
      const half = n.sizes[i]! / 2;
      return { ...n, children: n.children.toSpliced(i + 1, 0, fresh), sizes: n.sizes.toSpliced(i, 1, half, half) };
    }
    return { ...n, children: n.children.map(go) };
  };
  return mapTab(l, tabId, (t) => ({ ...t, root: go(t.root), focus: fresh.id }));
}

/** Closes one shell: its space goes to a neighbour, and a tab with no shells left closes. */
export function closeLeaf(l: Layout, tabId: string, leafId: string): Layout {
  const tab = l.tabs.find((t) => t.id === tabId);
  if (!tab) return l;
  const all = leaves(tab.root);
  if (all.length <= 1) return closeTab(l, tabId);
  const go = (n: Node): Node | null => {
    if (n.kind === "leaf") return n.id === leafId ? null : n;
    const kept: Node[] = [];
    const sizes: number[] = [];
    n.children.forEach((c, i) => {
      const r = go(c);
      const size = n.sizes[i]!; // valid() keeps sizes as long as children
      if (r) { kept.push(r); sizes.push(size); }
      else if (sizes.length) sizes[sizes.length - 1]! += size;
      else if (i + 1 < n.sizes.length) n.sizes[i + 1]! += size;
    });
    if (!kept.length) return null;
    if (kept.length === 1) return kept[0]!;
    return { ...n, children: kept, sizes: normalize(sizes) };
  };
  const at = all.findIndex((x) => x.id === leafId);
  const root = go(structuredClone(tab.root))!;
  const focus = tab.focus === leafId ? all[at > 0 ? at - 1 : 1]!.id : tab.focus;
  return mapTab(l, tabId, (t) => ({ ...t, root, focus }));
}

/** New sizes (percentages) for a split, from the resize handles. */
export function setSizes(l: Layout, tabId: string, splitId: string, sizes: number[]): Layout {
  const go = (n: Node): Node => (n.kind === "leaf" ? n : n.id === splitId ? { ...n, sizes } : { ...n, children: n.children.map(go) });
  return mapTab(l, tabId, (t) => ({ ...t, root: go(t.root) }));
}

export function setCwd(l: Layout, leafId: string, cwd: string): Layout {
  const go = (n: Node): Node => (n.kind === "leaf" ? (n.id === leafId ? { ...n, cwd } : n) : { ...n, children: n.children.map(go) });
  return { ...l, tabs: l.tabs.map((t) => ({ ...t, root: go(t.root) })) };
}

function normalize(sizes: number[]) {
  const sum = sizes.reduce((a, b) => a + b, 0) || 1;
  return sizes.map((s) => (s * 100) / sum);
}

// --- saving -----------------------------------------------------------------------------
const key = (projectId: string) => `linux.layout.${projectId}`;

function valid(n: unknown): n is Node {
  const x = n as Node;
  if (!x || typeof x.id !== "string") return false;
  if (x.kind === "leaf") return true;
  return x.kind === "split" && (x.dir === "row" || x.dir === "col") && Array.isArray(x.children) && x.children.length >= 2
    && Array.isArray(x.sizes) && x.sizes.length === x.children.length && x.children.every(valid);
}

export function loadLayout(projectId: string): Layout {
  const l = prefs.get<Layout | null>(key(projectId), null);
  const tabs = (l?.tabs ?? []).filter((t) => t && typeof t.id === "string" && typeof t.title === "string" && valid(t.root));
  if (!l || l.v !== 2 || !tabs.length) return newLayout();
  for (const t of tabs) {
    if (!leaves(t.root).some((x) => x.id === t.focus)) t.focus = leaves(t.root)[0]!.id;
    const renamed = OLD_NAMES[t.title];
    if (renamed) t.title = t.title === "shell" ? shellName(tabs.filter((x) => x !== t)) : renamed;
  }
  return { v: 2, tabs, active: tabs.some((t) => t.id === l.active) ? l.active : tabs[0]!.id };
}

export const saveLayout = (projectId: string, l: Layout) => prefs.set(key(projectId), l);
