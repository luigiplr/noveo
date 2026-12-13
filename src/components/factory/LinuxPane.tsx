import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Terminal } from "@xterm/xterm";
import { CircleHelp, Columns2, Loader2, Plus, Rows2, X } from "lucide-react";
import { XTerm } from "./XTerm";
import { attachShell, type Attached } from "@/ui/linuxShell";
import { registerTerminal } from "@/ui/terminals";
import { prefs, useFactory } from "@/ui/factory";
import { NEXT_PORT } from "@/linux";
import { watchLayout } from "@/ui/popout";
import * as T from "@/ui/termLayout";
import { BootLogView } from "./BootLog";
import { DevServerView, HEALTH } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cn } from "@/ui/utils";
import { NO_AUTOFILL } from "@/components/ui/input";

// The Linux tab as a terminal multiplexer, laid out and driven like tmux: windows (shells, the
// dev server, the boot log) in a status line at the bottom, each window split into panes, and
// tmux's Ctrl-b prefix keys. The ⌘ shortcuts below work too.

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
// Keys the browser lets a page have (it keeps ⌘T, ⌘W and ⌘N). Option-arrows stay with the
// shell (word moves), so moving between panes takes ⌥⌘ arrows, as in iTerm.
const KEYS = mac
  ? { add: "⌃⇧`", right: "⌘D", down: "⌘⇧D", close: "⌃⇧W", clear: "⌘K", copy: "⌘C", paste: "⌘V" }
  : { add: "Ctrl+Shift+`", right: "Ctrl+Shift+D", down: "Ctrl+Shift+E", close: "Alt+Shift+W", clear: "Ctrl+Shift+K", copy: "", paste: "" };
type Action = "add" | "right" | "down" | "dev" | "close" | "clear" | "zoom";
type Arrow = "left" | "right" | "up" | "down";
function keyAction(e: KeyboardEvent): Action | `focus-${Arrow}` | null {
  const k = e.key.toLowerCase();
  if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && e.code === "Backquote") return "add";
  if (mac) {
    if (e.metaKey && !e.ctrlKey && !e.altKey && k === "d") return e.shiftKey ? "down" : "right";
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === "k") return "clear";
    if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && k === "w") return "close";
    if (e.metaKey && e.altKey && !e.ctrlKey && k.startsWith("arrow")) return `focus-${k.slice(5) as Arrow}`;
  } else {
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "d") return "right";
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "e") return "down";
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "k") return "clear";
    if (e.altKey && e.shiftKey && !e.ctrlKey && k === "w") return "close";
    if (e.ctrlKey && e.altKey && !e.shiftKey && k.startsWith("arrow")) return `focus-${k.slice(5) as Arrow}`;
  }
  return null;
}
const isPrefix = (e: KeyboardEvent) => e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b";

type Live = { term: Terminal; shell?: Attached };
/** What the status line shows instead of the windows: a y/n question or the rename prompt, as tmux does. */
type Prompt = { kind: "confirm"; text: string; yes: () => void } | { kind: "rename"; tabId: string };

/**
 * The Linux tab: tmux-style windows (shells, the dev server, the boot log) split into panes
 * (react-resizable-panels). Every shell pane is its own shell in the guest. Mounted on first
 * view and kept alive.
 */
export function LinuxPane({ active }: { active: boolean }) {
  const linuxReady = useFactory((s) => s.linuxReady);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const [layout, setLayout] = useState(() => T.loadLayout(projectId));
  const [modes, setModes] = useState<Record<string, Attached["mode"]>>({});
  const [narrow, setNarrow] = useState(false);
  // Zoomed pane per window (tmux's `z`); not kept across reloads, as in tmux.
  const [zoom, setZoom] = useState<Record<string, string>>({});
  const [armed, setArmed] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const live = useRef(new Map<string, Live>());
  const wantFocus = useRef<string | null>(null);
  const current = useRef(layout);
  current.current = layout;
  const keyState = useRef({ armed, prompt });
  keyState.current = { armed, prompt };

  // Another project: its own layout, with fresh shells.
  const loadedFor = useRef(projectId);
  useEffect(() => {
    if (loadedFor.current === projectId) return;
    loadedFor.current = projectId;
    setLayout(T.loadLayout(projectId));
  }, [projectId]);
  useEffect(() => { T.saveLayout(loadedFor.current, layout); }, [layout]);

  // Narrow (a phone, a slim pop-out): side-by-side splits stack instead.
  useEffect(() => {
    const el = root.current!;
    return watchLayout(el, () => setNarrow(el.clientWidth > 0 && el.clientWidth < 520));
  }, []);

  const hosts = useRef(new Map<string, HTMLDivElement>());
  const focusTerm = useCallback((leafId: string) => {
    const t = live.current.get(leafId)?.term;
    if (t) return void requestAnimationFrame(() => t.focus());
    wantFocus.current = leafId; // a shell: focused once it opens
    // A pane with no terminal (the boot log) takes focus itself, so the keys still reach us.
    requestAnimationFrame(() => hosts.current.get(leafId)?.querySelector<HTMLElement>("[data-pane-body]")?.focus({ preventScroll: true }));
  }, []);

  const tab = layout.tabs.find((t) => t.id === layout.active) ?? null;
  useEffect(() => {
    if (active && tab) focusTerm(tab.focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, tab?.id]);

  // --- actions --------------------------------------------------------------------------
  const selectTab = useCallback((tabId: string) => {
    const t = current.current.tabs.find((x) => x.id === tabId);
    if (!t) return;
    setLayout((l) => ({ ...l, active: tabId }));
    focusTerm(t.focus);
  }, [focusTerm]);

  const act = useCallback((a: Action, leafId?: string) => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    if (a === "add" || !t) {
      if (a === "close" || a === "clear" || a === "zoom") return;
      const next = T.addTab(l, undefined, a === "dev" ? "dev" : undefined);
      setLayout(next);
      focusTerm(next.tabs.at(-1)!.focus);
      return;
    }
    const id = leafId ?? t.focus;
    if (a === "right" || a === "down" || a === "dev") {
      const src = T.leaves(t.root).find((x) => x.id === id);
      const next = T.splitLeaf(l, t.id, id, a === "down" ? "col" : "row", src?.view ? undefined : src?.cwd, a === "dev" ? "dev" : undefined);
      setLayout(next);
      setZoom((z) => ({ ...z, [t.id]: "" }));
      focusTerm(next.tabs.find((x) => x.id === t.id)!.focus);
    } else if (a === "close") {
      const next = T.closeLeaf(l, t.id, id);
      setLayout(next);
      const nt = next.tabs.find((x) => x.id === next.active);
      if (nt) focusTerm(nt.focus);
    } else if (a === "zoom") {
      if (T.leaves(t.root).length < 2) return;
      setLayout(T.focusLeaf(l, t.id, id));
      setZoom((z) => ({ ...z, [t.id]: z[t.id] === id ? "" : id }));
      focusTerm(id);
    } else {
      live.current.get(id)?.term.clear();
      focusTerm(id);
    }
  }, [focusTerm]);

  const moveFocus = useCallback((dir: Arrow | "next") => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    const box = root.current;
    if (!t || !box || zoom[t.id]) return;
    const all = T.leaves(t.root);
    let to: string | undefined;
    if (dir === "next") to = all[(all.findIndex((x) => x.id === t.focus) + 1) % all.length]?.id;
    else {
      const rect = (id: string) => box.querySelector(`[data-tab="${t.id}"] [data-leaf="${id}"]`)?.getBoundingClientRect();
      const from = rect(t.focus);
      if (!from) return;
      const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
      let best: { id: string; d: number } | null = null;
      for (const x of all) {
        const r = x.id === t.focus ? null : rect(x.id);
        if (!r) continue;
        const ok = dir === "left" ? r.right <= from.left + 1 : dir === "right" ? r.left >= from.right - 1 : dir === "up" ? r.bottom <= from.top + 1 : r.top >= from.bottom - 1;
        if (!ok) continue;
        const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
        const d = dir === "left" || dir === "right" ? Math.abs(dx) + 2 * Math.abs(dy) : Math.abs(dy) + 2 * Math.abs(dx);
        if (!best || d < best.d) best = { id: x.id, d };
      }
      to = best?.id;
    }
    if (to && to !== t.focus) { setLayout(T.focusLeaf(l, t.id, to)); focusTerm(to); }
  }, [focusTerm, zoom]);

  const confirmClose = useCallback((what: "pane" | "window") => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    if (!t) return;
    const index = l.tabs.indexOf(t);
    if (what === "window") setPrompt({ kind: "confirm", text: `kill-window ${t.title}? (y/n)`, yes: () => setLayout((x) => T.closeTab(x, t.id)) });
    else setPrompt({ kind: "confirm", text: `kill-pane ${index}.${T.leaves(t.root).findIndex((x) => x.id === t.focus)}? (y/n)`, yes: () => act("close") });
  }, [act]);

  /** The key after Ctrl-b, as tmux's default bindings have it. */
  const prefixKey = useCallback((e: KeyboardEvent) => {
    const l = current.current;
    const i = l.tabs.findIndex((x) => x.id === l.active);
    const k = e.key;
    if (e.ctrlKey && k.toLowerCase() === "b") {
      // Ctrl-b twice: the program in the pane gets one.
      const t = l.tabs[i];
      if (t) live.current.get(t.focus)?.term.input("\x02");
    } else if (k === "c") act("add");
    else if (k === "%") act("right");
    else if (k === '"') act("down");
    else if (k.startsWith("Arrow")) moveFocus(k.slice(5).toLowerCase() as Arrow);
    else if (k === "o") moveFocus("next");
    else if (k === "x") confirmClose("pane");
    else if (k === "&") confirmClose("window");
    else if ((k === "n" || k === "p") && l.tabs.length) selectTab(l.tabs[(i + (k === "n" ? 1 : l.tabs.length - 1)) % l.tabs.length].id);
    else if (/^[0-9]$/.test(k) && l.tabs[+k]) selectTab(l.tabs[+k].id);
    else if (k === "," && l.active) setPrompt({ kind: "rename", tabId: l.active });
    else if (k === "z") act("zoom");
  }, [act, moveFocus, confirmClose, selectTab]);

  // Keys, while focus is in this pane (on this page or in its pop-out). Capture phase: xterm
  // would take them first.
  useEffect(() => {
    const el = root.current!;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input")) return; // the rename prompt has its own
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return;
      const { armed, prompt } = keyState.current;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (prompt?.kind === "confirm") {
        stop();
        setPrompt(null);
        if (e.key === "y" || e.key === "Y") prompt.yes();
        const t = current.current.tabs.find((x) => x.id === current.current.active);
        if (t) focusTerm(t.focus);
        return;
      }
      if (armed) { stop(); setArmed(false); if (e.key !== "Escape") prefixKey(e); return; }
      if (isPrefix(e)) { stop(); setArmed(true); return; }
      const a = keyAction(e);
      if (!a) return;
      stop();
      if (a.startsWith("focus-")) moveFocus(a.slice(6) as Arrow);
      else act(a as Action);
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, [act, moveFocus, prefixKey, focusTerm]);

  // --- panes -----------------------------------------------------------------------------
  // A pane's content lives in a host element of its own, rendered through a portal and moved
  // into whichever split slot shows it now, so splitting, zooming or closing a neighbour never
  // restarts a shell.
  const hostFor = useCallback((id: string) => {
    let h = hosts.current.get(id);
    if (!h) {
      h = (root.current?.ownerDocument ?? document).createElement("div");
      h.className = "absolute inset-0";
      hosts.current.set(id, h);
    }
    return h;
  }, []);
  const all = useMemo(() => layout.tabs.flatMap((t) => T.leaves(t.root).map((x) => ({ leaf: x, tab: t.id }))), [layout]);
  useEffect(() => {
    const ids = new Set(all.map((x) => x.leaf.id));
    for (const [id, h] of hosts.current) if (!ids.has(id)) { h.remove(); hosts.current.delete(id); }
  }, [all]);

  const onReady = useCallback((leafId: string, tabId: string, cwd: string | undefined, t: Terminal) => {
    const entry: Live = { term: t };
    live.current.set(leafId, entry);
    if (wantFocus.current === leafId) { wantFocus.current = null; t.focus(); }
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unregister = registerTerminal(leafId, t); // agents read it as /tmp/noveo/terminal.log (guestLogs.ts)
    // The folder it is in, kept for the next visit: looked up shortly after each command.
    const sub = t.onData((d) => {
      if (!d.includes("\r")) return;
      clearTimeout(timer);
      timer = setTimeout(() => void entry.shell?.cwd().then((c) => {
        if (c && !gone) setLayout((l) => T.setCwd(l, leafId, c));
      }), 800);
    });
    void attachShell(t, {
      cwd,
      onExit: () => setLayout((l) => T.closeLeaf(l, tabId, leafId)), // `exit` closes the pane
    }).then((a) => {
      if (gone) return a.dispose();
      entry.shell = a;
      setModes((m) => ({ ...m, [leafId]: a.mode }));
      a.resize();
    }, (e) => { if (!gone) t.write(`\x1b[31m${String((e as Error)?.message ?? e)}\x1b[0m\r\n`); });
    return () => {
      gone = true;
      clearTimeout(timer);
      unregister();
      sub.dispose();
      entry.shell?.dispose();
      live.current.delete(leafId);
    };
  }, []);

  const empty = layout.tabs.length === 0;
  const lineMode = tab ? modes[tab.focus] === "line" : false;
  const shellsHere = tab ? T.leaves(tab.root).some((x) => !x.view) : false;

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col bg-term">
      <div className="relative min-h-0 flex-1">
        {layout.tabs.map((t) => {
          const many = T.leaves(t.root).length > 1;
          const z = zoom[t.id] && T.leaves(t.root).some((x) => x.id === zoom[t.id]) ? zoom[t.id] : null;
          return (
            <div key={t.id} className="absolute inset-0" data-tab={t.id} hidden={t.id !== layout.active}>
              <div className="absolute inset-0" hidden={!!z}>
                <SplitView node={t.root} narrow={narrow} focus={many ? t.focus : null} zoomed={z} host={hostFor} onSizes={(splitId, sizes) => setLayout((l) => T.setSizes(l, t.id, splitId, sizes))} />
              </div>
              {z && <Slot id={z} host={hostFor(z)} focused={false} claim />}
            </div>
          );
        })}
        {empty && (
          <div className="absolute inset-0 grid place-items-center">
            <Button size="sm" variant="outline" onClick={() => act("add")}><Plus className="size-3.5" /> New shell</Button>
          </div>
        )}
        {!linuxReady && shellsHere && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-term text-xs text-muted-foreground">
            <span className="flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Starting Linux…</span>
          </div>
        )}
      </div>
      <StatusLine
        layout={layout}
        zoomed={(id) => !!zoom[id]}
        armed={armed}
        prompt={prompt}
        lineMode={lineMode}
        onSelect={selectTab}
        onDone={() => { const t = current.current.tabs.find((x) => x.id === current.current.active); if (t) focusTerm(t.focus); }}
        onRename={(tabId) => setPrompt({ kind: "rename", tabId })}
        onRenamed={(tabId, title) => {
          setPrompt(null);
          if (title !== null) setLayout((l) => T.renameTab(l, tabId, title));
          const t = current.current.tabs.find((x) => x.id === current.current.active);
          if (t) focusTerm(t.focus);
        }}
        act={act}
      />
      {all.map(({ leaf, tab: tabId }) => createPortal(
        <PaneMenu
          view={leaf.view}
          zoomed={zoom[tabId] === leaf.id}
          onFocus={() => setLayout((l) => (l.active === tabId ? T.focusLeaf(l, tabId, leaf.id) : l))}
          term={() => live.current.get(leaf.id)?.term}
          act={(a) => { setLayout((l) => T.focusLeaf(l, tabId, leaf.id)); act(a, leaf.id); }}
        >
          {leaf.view === "dev" ? (
            <DevServerView onTerm={(t) => {
              if (!t) return void live.current.delete(leaf.id);
              live.current.set(leaf.id, { term: t });
              if (wantFocus.current === leaf.id) { wantFocus.current = null; t.focus(); }
            }} />
          ) : leaf.view === "boot" ? (
            <BootLogView className="absolute inset-0" />
          ) : (
            <XTerm onReady={(t) => onReady(leaf.id, tabId, leaf.cwd, t)} onResize={() => live.current.get(leaf.id)?.shell?.resize()} />
          )}
        </PaneMenu>,
        hostFor(leaf.id),
        leaf.id,
      ))}
    </div>
  );
}

// --- the status line -----------------------------------------------------------------------
// tmux's green, softened for the app: one hue for the bar, the current window and the active
// pane's border, in light and dark.
const TMUX = {
  bar: "bg-[oklch(0.94_0.03_155)] text-[oklch(0.33_0.06_155)] dark:bg-[oklch(0.25_0.03_155)] dark:text-[oklch(0.86_0.045_155)]",
  on: "bg-[oklch(0.5_0.1_155)] text-white dark:bg-[oklch(0.74_0.1_155)] dark:text-[oklch(0.2_0.03_155)]",
  hover: "hover:bg-[oklch(0.5_0.1_155/0.1)] active:bg-[oklch(0.5_0.1_155/0.18)] dark:hover:bg-[oklch(0.74_0.1_155/0.12)] dark:active:bg-[oklch(0.74_0.1_155/0.2)]",
  focus: "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[oklch(0.5_0.1_155)] dark:focus-visible:ring-[oklch(0.74_0.1_155)]",
  border: "border-[oklch(0.55_0.1_155)] dark:border-[oklch(0.7_0.1_155)]",
};

/** tmux's status line: `[noveo] 0:shell* 1:dev …` on the left; the dev server, the time and the tools on the right. */
function StatusLine({ layout, zoomed, armed, prompt, lineMode, onSelect, onRename, onRenamed, onDone, act }: {
  layout: T.Layout;
  zoomed: (tabId: string) => boolean;
  armed: boolean;
  prompt: Prompt | null;
  lineMode: boolean;
  onSelect: (tabId: string) => void;
  onRename: (tabId: string) => void;
  onRenamed: (tabId: string, title: string | null) => void;
  /** Focus goes back to the pane (after the keys sheet closes). */
  onDone: () => void;
  act: (a: Action) => void;
}) {
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const now = useClock();
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [more, setMore] = useState({ left: false, right: false });
  const [hint, setHint] = useState(false);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    return watchLayout(el, () => { if (el.clientWidth) setWidth(el.clientWidth); });
  }, [prompt]);
  // The first time the pane opens: a word on the prefix keys, once.
  useEffect(() => {
    if (prefs.get("linux.keysHint", false)) return;
    prefs.set("linux.keysHint", true);
    setHint(true);
    const t = setTimeout(() => setHint(false), 12_000);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => { if (armed) setHint(false); }, [armed]);
  // The window list scrolls to keep the current one in view; < and > say there are more.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const cur = el.querySelector<HTMLElement>("[aria-selected=true]");
    if (cur) {
      if (cur.offsetLeft < el.scrollLeft + 4) el.scrollLeft = cur.offsetLeft - 4;
      else if (cur.offsetLeft + cur.offsetWidth > el.scrollLeft + el.clientWidth - 4) el.scrollLeft = cur.offsetLeft + cur.offsetWidth - el.clientWidth + 4;
    }
    const m = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    if (m.left !== more.left || m.right !== more.right) setMore(m);
  });

  const renaming = prompt?.kind === "rename" ? layout.tabs.find((t) => t.id === prompt.tabId) : undefined;
  if (prompt?.kind === "confirm" || renaming) {
    return (
      <div className="flex h-7 shrink-0 items-center gap-2 bg-amber-200 px-3 font-mono text-[12px] text-amber-950 dark:bg-amber-300 dark:text-black">
        {renaming ? (
          <>
            <span className="shrink-0 opacity-70">(rename-window)</span>
            <input
              {...NO_AUTOFILL}
              autoFocus
              defaultValue={renaming.title}
              aria-label="Window name"
              maxLength={40}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => onRenamed(renaming.id, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); onRenamed(renaming.id, e.currentTarget.value); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onRenamed(renaming.id, null); }
              }}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
          </>
        ) : (
          <span className="truncate">{prompt?.kind === "confirm" ? prompt.text : ""}</span>
        )}
      </div>
    );
  }

  const h = HEALTH[health];
  const cur = layout.tabs.findIndex((t) => t.id === layout.active);
  // What fits: the port and date go first, then the time, then the split buttons (the keys sheet has them).
  const roomy = width >= 640, mid = width >= 440, tight = width < 340;
  return (
    <div ref={bar} className={cn("relative flex h-7 shrink-0 items-center gap-1 px-1 font-mono text-[12px] select-none", TMUX.bar)}>
      {hint && (
        <div className="absolute right-1.5 bottom-full z-30 mb-1.5 flex items-center gap-2 rounded-md border bg-popover py-1 pr-1 pl-2.5 font-sans text-xs text-popover-foreground shadow-sm animate-in fade-in slide-in-from-bottom-1">
          <span><Kbd>⌃b</Kbd> then <Kbd>c</Kbd> <Kbd>%</Kbd> <Kbd>"</Kbd> … for windows and splits. <span className="text-muted-foreground">? lists them all.</span></span>
          <button aria-label="Dismiss" onClick={() => setHint(false)} className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-3" /></button>
        </div>
      )}
      <span className="shrink-0 px-1.5 opacity-75">[noveo]</span>
      {more.left && <span className="shrink-0 opacity-50" aria-hidden>‹</span>}
      <div ref={list} role="tablist" aria-label="Windows" className="relative flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-hidden whitespace-nowrap">
        {layout.tabs.map((t, i) => {
          const on = i === cur;
          // tmux's flags: * the current window, - the one before it, Z a zoomed pane.
          const flag = (on ? "*" : i === cur - 1 ? "-" : "") + (zoomed(t.id) ? "Z" : "");
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              title="Double-click to rename"
              onClick={() => onSelect(t.id)}
              onDoubleClick={() => onRename(t.id)}
              className={cn("h-6 shrink-0 rounded px-2 transition-colors", TMUX.focus, on ? TMUX.on : TMUX.hover)}
            >
              {i}:{t.title}<span className={cn(!flag && "invisible")}>{flag || "*"}</span>
            </button>
          );
        })}
      </div>
      {more.right && <span className="shrink-0 opacity-50" aria-hidden>›</span>}
      {armed && <span className={cn("shrink-0 rounded px-1.5 leading-5", TMUX.on)}>⌃b</span>}
      {lineMode && roomy && <span className="shrink-0 opacity-70">line mode</span>}
      <span className="flex shrink-0 items-center gap-1.5 px-1" title={`next dev: ${h.label.toLowerCase()}`}>
        <span className={cn("size-2 rounded-full", h.dot)} aria-hidden />
        {mid && <span>next :{NEXT_PORT}</span>}
        <span className="sr-only">{h.label}</span>
      </span>
      {!tight && <span className="shrink-0 px-1 tabular-nums opacity-80">{now.time}{roomy && ` ${now.date}`}</span>}
      <span className="flex shrink-0 items-center">
        <BarButton label="New window" keys="⌃b c" onClick={() => act("add")}><Plus /></BarButton>
        {mid && <BarButton label="Split right" keys="⌃b %" onClick={() => act("right")}><Columns2 /></BarButton>}
        {mid && <BarButton label="Split down" keys='⌃b "' onClick={() => act("down")}><Rows2 /></BarButton>}
        <KeysSheet act={act} onDone={onDone} />
      </span>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-muted px-1 font-mono text-[11px] text-foreground">{children}</kbd>;
}

const PREFIX_KEYS: Array<[string, string]> = [
  ["c", "New window"],
  ["%", "Split right"],
  ['"', "Split down"],
  ["← ↑ → ↓", "Move between panes"],
  ["o", "Next pane"],
  ["z", "Zoom the pane"],
  ["x", "Close the pane"],
  ["n  p", "Next, previous window"],
  ["0 – 9", "Go to a window"],
  [",", "Rename the window"],
  ["&", "Close the window"],
  ["⌃b", "Send ⌃b to the shell"],
];

/** The ? in the status line: the prefix keys, and the split buttons when the bar has no room for them. */
function KeysSheet({ act, onDone }: { act: (a: Action) => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const run = (a: Action) => { setOpen(false); act(a); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button aria-label="Keys" className={cn("grid size-7 place-items-center rounded opacity-75 hover:opacity-100 [&_svg]:size-3.5", TMUX.hover, TMUX.focus)}>
              <CircleHelp />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">Keys</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" className="w-72 p-0" onCloseAutoFocus={(e) => { e.preventDefault(); onDone(); }}>
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-[13px] font-medium">Keys</span>
          <span className="text-xs text-muted-foreground">Press <Kbd>⌃b</Kbd>, then</span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-[12.5px]">
          {PREFIX_KEYS.map(([k, what]) => (
            <Fragment key={k}>
              <dt className="flex gap-1">{k.split(/\s{2}|(?<=[←↑→↓]) /).map((x) => <Kbd key={x}>{x}</Kbd>)}</dt>
              <dd className="text-muted-foreground">{what}</dd>
            </Fragment>
          ))}
        </dl>
        <div className="flex gap-1 border-t p-1.5">
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("add")}><Plus className="size-3.5" /> Window</Button>
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("right")}><Columns2 className="size-3.5" /> Right</Button>
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("down")}><Rows2 className="size-3.5" /> Down</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function useClock() {
  const read = () => {
    const d = new Date();
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const date = `${String(d.getDate()).padStart(2, "0")}-${d.toLocaleString("en", { month: "short" })}-${String(d.getFullYear()).slice(2)}`;
    return { time, date };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function BarButton({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button aria-label={label} onClick={onClick} className={cn("grid size-7 place-items-center rounded opacity-75 hover:opacity-100 [&_svg]:size-3.5", TMUX.hover, TMUX.focus)}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label} <span className="ml-1 font-mono opacity-60">{keys}</span></TooltipContent>
    </Tooltip>
  );
}

// --- splits --------------------------------------------------------------------------------
/** A window's panes: groups of panels, nested; a leaf is the slot its content is moved into. */
function SplitView({ node, narrow, focus, zoomed, host, onSizes }: {
  node: T.Node;
  narrow: boolean;
  focus: string | null;
  zoomed: string | null;
  host: (id: string) => HTMLDivElement;
  onSizes: (splitId: string, sizes: number[]) => void;
}) {
  if (node.kind === "leaf") return <Slot id={node.id} host={host(node.id)} focused={focus === node.id} claim={zoomed !== node.id} />;
  const orientation = narrow || node.dir === "col" ? "vertical" : "horizontal";
  const ids = node.children.map((c) => c.id);
  return (
    <ResizablePanelGroup
      // New children or a new direction: the group starts again from the saved sizes.
      key={`${node.id}:${orientation}:${ids.join(",")}`}
      orientation={orientation}
      defaultLayout={Object.fromEntries(ids.map((id, i) => [id, node.sizes[i]]))}
      onLayoutChanged={(lay, meta) => {
        if (!meta.isUserInteraction) return;
        const req = meta.requestedLayout ?? lay;
        onSizes(node.id, ids.map((id) => req[id] ?? lay[id]));
      }}
    >
      {node.children.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <ResizableHandle />}
          <ResizablePanel id={c.id} minSize={56} className="relative">
            <SplitView node={c} narrow={narrow} focus={focus} zoomed={zoomed} host={host} onSizes={onSizes} />
          </ResizablePanel>
        </Fragment>
      ))}
    </ResizablePanelGroup>
  );
}

/**
 * Where a pane shows: its host element is moved in here (`claim`). The focused pane's borders
 * are drawn in the accent colour on the sides it shares with other panes, as tmux does.
 */
function Slot({ id, host, focused, claim }: { id: string; host: HTMLDivElement; focused: boolean; claim: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ l: false, r: false, t: false, b: false });
  useLayoutEffect(() => {
    if (claim && host.parentNode !== el.current) el.current!.prepend(host);
  });
  useEffect(() => {
    if (!focused) return;
    const me = el.current!;
    const measure = () => {
      const box = me.closest("[data-tab]")?.getBoundingClientRect();
      const r = me.getBoundingClientRect();
      if (!box || !r.width) return;
      const e = { l: r.left > box.left + 1, r: r.right < box.right - 1, t: r.top > box.top + 1, b: r.bottom < box.bottom - 1 };
      setEdges((p) => (p.l === e.l && p.r === e.r && p.t === e.t && p.b === e.b ? p : e));
    };
    measure();
    return watchLayout(me, measure);
  }, [focused]);
  return (
    <div ref={el} data-leaf={id} className="absolute inset-0">
      {focused && (
        <div
          className={cn(
            cn("pointer-events-none absolute inset-0 z-10", TMUX.border),
            edges.l && "border-l", edges.r && "border-r", edges.t && "border-t", edges.b && "border-b",
          )}
        />
      )}
    </div>
  );
}

/** One pane (a shell, the dev server's log or the boot log) with its context menu. */
function PaneMenu({ view, zoomed, onFocus, term, act, children }: {
  view?: T.View;
  zoomed: boolean;
  onFocus: () => void;
  term: () => Terminal | undefined;
  act: (a: Action) => void;
  children: ReactNode;
}) {
  const [selection, setSelection] = useState(false);
  const clip = () => (term()?.element?.ownerDocument.defaultView ?? window).navigator.clipboard;
  return (
    <ContextMenu onOpenChange={(open) => { if (open) setSelection(!!term()?.hasSelection()); }}>
      <ContextMenuTrigger asChild>
        <div data-pane-body tabIndex={-1} className="absolute inset-0 outline-none" onFocusCapture={onFocus} onPointerDownCapture={onFocus}>
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-48" onCloseAutoFocus={(e) => { e.preventDefault(); term()?.focus(); }}>
        <Item keys={KEYS.right} onSelect={() => act("right")}>Split right</Item>
        <Item keys={KEYS.down} onSelect={() => act("down")}>Split down</Item>
        {view !== "dev" && <Item keys="" onSelect={() => act("dev")}>Show dev server</Item>}
        <Item keys="⌃B Z" onSelect={() => act("zoom")}>{zoomed ? "Unzoom" : "Zoom"}</Item>
        {view !== "boot" && (
          <>
            <ContextMenuSeparator />
            <Item keys={KEYS.copy} disabled={!selection} onSelect={() => { const s = term()?.getSelection(); if (s) void clip().writeText(s).catch(() => {}); }}>Copy</Item>
            {!view && <Item keys={KEYS.paste} onSelect={() => void clip().readText().then((s) => { if (s) term()?.paste(s); }, () => {})}>Paste</Item>}
            <Item keys={KEYS.clear} onSelect={() => act("clear")}>Clear</Item>
          </>
        )}
        <ContextMenuSeparator />
        <Item keys={KEYS.close} variant="destructive" onSelect={() => act("close")}>Close</Item>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Item({ keys, children, ...props }: { keys: string; children: ReactNode } & ComponentProps<typeof ContextMenuItem>) {
  return (
    <ContextMenuItem className="py-1 text-[13px]" {...props}>
      {children}
      {keys && <ContextMenuShortcut>{keys}</ContextMenuShortcut>}
    </ContextMenuItem>
  );
}
