import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Terminal } from "@xterm/xterm";
import { Activity, Columns2, Loader2, Plus, Rows2, ScrollText, X } from "lucide-react";
import { XTerm } from "./XTerm";
import { attachShell, type Attached } from "@/ui/linuxShell";
import { useFactory } from "@/ui/factory";
import { watchLayout } from "@/ui/popout";
import * as T from "@/ui/termLayout";
import { BootLogView } from "./BootLog";
import { DevServerView, HealthDot } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cn } from "@/ui/utils";

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
// Keys the browser lets a page have (it keeps ⌘T, ⌘W and ⌘N). Option-arrows stay with the
// shell (word moves), so moving between splits takes ⌥⌘ arrows, as in iTerm.
const KEYS = mac
  ? { add: "⌃⇧`", right: "⌘D", down: "⌘⇧D", close: "⌃⇧W", clear: "⌘K", copy: "⌘C", paste: "⌘V" }
  : { add: "Ctrl+Shift+`", right: "Ctrl+Shift+D", down: "Ctrl+Shift+E", close: "Alt+Shift+W", clear: "Ctrl+Shift+K", copy: "", paste: "" };
type Action = "add" | "right" | "down" | "dev" | "close" | "clear";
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

type Live = { term: Terminal; shell?: Attached };

/**
 * The Linux tab: shells in tabs, each tab split into panes (react-resizable-panels), and the
 * boot log. Every pane is its own shell in the guest. Mounted on first view and kept alive.
 */
export function LinuxPane({ active }: { active: boolean }) {
  const linuxReady = useFactory((s) => s.linuxReady);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const [layout, setLayout] = useState(() => T.loadLayout(projectId));
  const [shown, setShown] = useState<"shells" | "dev" | "log">("shells");
  const [devSeen, setDevSeen] = useState(false);
  useEffect(() => { if (shown === "dev") setDevSeen(true); }, [shown]);
  const [modes, setModes] = useState<Record<string, Attached["mode"]>>({});
  const [narrow, setNarrow] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const live = useRef(new Map<string, Live>());
  const wantFocus = useRef<string | null>(null);
  const current = useRef(layout);
  current.current = layout;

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

  const focusTerm = useCallback((leafId: string) => {
    const t = live.current.get(leafId)?.term;
    if (t) requestAnimationFrame(() => t.focus());
    else wantFocus.current = leafId; // focused once it opens
  }, []);

  const tab = layout.tabs.find((t) => t.id === layout.active) ?? null;
  useEffect(() => {
    if (active && shown === "shells" && tab) focusTerm(tab.focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, shown, tab?.id]);

  // --- actions --------------------------------------------------------------------------
  const act = useCallback((a: Action, leafId?: string) => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    setShown("shells");
    if (a === "add" || !t) {
      if (a === "close" || a === "clear") return;
      const next = T.addTab(l);
      setLayout(next);
      focusTerm(next.tabs.at(-1)!.focus);
      return;
    }
    const id = leafId ?? t.focus;
    if (a === "right" || a === "down" || a === "dev") {
      const src = T.leaves(t.root).find((x) => x.id === id);
      const next = T.splitLeaf(l, t.id, id, a === "down" ? "col" : "row", src?.cwd, a === "dev" ? "dev" : undefined);
      setLayout(next);
      focusTerm(next.tabs.find((x) => x.id === t.id)!.focus);
    } else if (a === "close") {
      const next = T.closeLeaf(l, t.id, id);
      setLayout(next);
      const nt = next.tabs.find((x) => x.id === next.active);
      if (nt) focusTerm(nt.focus);
    } else {
      live.current.get(id)?.term.clear();
      focusTerm(id);
    }
  }, [focusTerm]);

  const moveFocus = useCallback((dir: Arrow) => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    const box = root.current;
    if (!t || !box) return;
    const rect = (id: string) => box.querySelector(`[data-leaf="${id}"]`)?.getBoundingClientRect();
    const from = rect(t.focus);
    if (!from) return;
    const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
    let best: { id: string; d: number } | null = null;
    for (const x of T.leaves(t.root)) {
      const r = x.id === t.focus ? null : rect(x.id);
      if (!r) continue;
      const ok = dir === "left" ? r.right <= from.left + 1 : dir === "right" ? r.left >= from.right - 1 : dir === "up" ? r.bottom <= from.top + 1 : r.top >= from.bottom - 1;
      if (!ok) continue;
      const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      const d = dir === "left" || dir === "right" ? Math.abs(dx) + 2 * Math.abs(dy) : Math.abs(dy) + 2 * Math.abs(dx);
      if (!best || d < best.d) best = { id: x.id, d };
    }
    if (best) { setLayout(T.focusLeaf(l, t.id, best.id)); focusTerm(best.id); }
  }, [focusTerm]);

  // Shortcuts, while focus is in this pane (on this page or in its pop-out). Capture phase:
  // xterm would take the keys first.
  useEffect(() => {
    const el = root.current!;
    const onKey = (e: KeyboardEvent) => {
      const a = keyAction(e);
      if (!a || (e.target as HTMLElement).closest?.("input")) return;
      e.preventDefault();
      e.stopPropagation();
      if (a.startsWith("focus-")) moveFocus(a.slice(6) as Arrow);
      else act(a as Action);
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, [act, moveFocus]);

  // --- shells ----------------------------------------------------------------------------
  // A pane's terminal lives in a host element of its own, rendered through a portal and moved
  // into whichever split slot shows it now, so splitting or closing a neighbour never
  // restarts a shell.
  const hosts = useRef(new Map<string, HTMLDivElement>());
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
      sub.dispose();
      entry.shell?.dispose();
      live.current.delete(leafId);
    };
  }, []);

  const empty = layout.tabs.length === 0;
  const focusedMode = tab ? modes[tab.focus] : undefined;

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b pr-1 pl-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" role="tablist">
          {layout.tabs.map((t) => (
            <ShellTab
              key={t.id}
              title={t.title}
              selected={shown === "shells" && t.id === layout.active}
              onSelect={() => { setShown("shells"); setLayout((l) => ({ ...l, active: t.id })); }}
              onClose={() => setLayout((l) => T.closeTab(l, t.id))}
              onRename={(title) => setLayout((l) => T.renameTab(l, t.id, title))}
            />
          ))}
          <IconButton label="New shell" keys={KEYS.add} onClick={() => act("add")}><Plus /></IconButton>
        </div>
        {shown === "shells" && focusedMode === "line" && <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">line mode</span>}
        <IconButton label="Split right" keys={KEYS.right} disabled={!tab || shown !== "shells"} onClick={() => act("right")}><Columns2 /></IconButton>
        <IconButton label="Split down" keys={KEYS.down} disabled={!tab || shown !== "shells"} onClick={() => act("down")}><Rows2 /></IconButton>
        <span className="mx-1 h-4 w-px shrink-0 bg-border" />
        {(["dev", "log"] as const).map((v) => {
          const label = v === "dev" ? "Dev server" : "Boot log";
          const Icon = v === "dev" ? Activity : ScrollText;
          // Narrow: icons, so the shells keep the room.
          const tab = (
            <button
              key={v}
              role="tab"
              aria-selected={shown === v}
              aria-label={label}
              onClick={() => setShown((s) => (s === v ? "shells" : v))}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 rounded py-0.5 text-[12px] whitespace-nowrap transition-colors",
                narrow ? "h-6 px-1.5" : "px-2",
                shown === v ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {narrow ? <Icon className="size-3.5" /> : v === "dev" && <HealthDot />}
              {!narrow && label}
              {narrow && v === "dev" && <HealthDot className="absolute top-0.5 right-0.5" />}
            </button>
          );
          return narrow ? (
            <Tooltip key={v}><TooltipTrigger asChild>{tab}</TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>
          ) : tab;
        })}
      </div>
      <div className="relative min-h-0 flex-1 bg-term">
        {layout.tabs.map((t) => (
          <div key={t.id} className="absolute inset-0" data-tab={t.id} hidden={shown !== "shells" || t.id !== layout.active}>
            <SplitView
              node={t.root}
              narrow={narrow}
              focus={T.leaves(t.root).length > 1 ? t.focus : null}
              host={hostFor}
              onSizes={(splitId, sizes) => setLayout((l) => T.setSizes(l, t.id, splitId, sizes))}
            />
          </div>
        ))}
        {shown === "shells" && empty && (
          <div className="absolute inset-0 grid place-items-center">
            <Button size="sm" variant="outline" onClick={() => act("add")}><Plus className="size-3.5" /> New shell</Button>
          </div>
        )}
        {shown === "shells" && !empty && !linuxReady && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-term text-xs text-muted-foreground">
            <span className="flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Starting Linux…</span>
          </div>
        )}
        {devSeen && <DevServerView className="absolute inset-0 bg-term" hidden={shown !== "dev"} />}
        {shown === "log" && <BootLogView className="absolute inset-0" />}
      </div>
      {all.map(({ leaf, tab: tabId }) => createPortal(
        <PaneMenu
          dev={leaf.view === "dev"}
          onFocus={() => setLayout((l) => (l.active === tabId ? T.focusLeaf(l, tabId, leaf.id) : l))}
          term={() => live.current.get(leaf.id)?.term}
          act={(a) => { setLayout((l) => T.focusLeaf(l, tabId, leaf.id)); act(a, leaf.id); }}
        >
          {leaf.view === "dev" ? (
            <DevServerView onTerm={(t) => { if (t) live.current.set(leaf.id, { term: t }); else live.current.delete(leaf.id); }} />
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

/** A tab's splits: groups of panels, nested; a leaf is the slot its shell is moved into. */
function SplitView({ node, narrow, focus, host, onSizes }: {
  node: T.Node;
  narrow: boolean;
  focus: string | null;
  host: (id: string) => HTMLDivElement;
  onSizes: (splitId: string, sizes: number[]) => void;
}) {
  if (node.kind === "leaf") return <Slot id={node.id} host={host(node.id)} focused={focus === node.id} />;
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
            <SplitView node={c} narrow={narrow} focus={focus} host={host} onSizes={onSizes} />
          </ResizablePanel>
        </Fragment>
      ))}
    </ResizablePanelGroup>
  );
}

/** Where a shell shows: its host element is moved in here; the ring marks the focused split. */
function Slot({ id, host, focused }: { id: string; host: HTMLDivElement; focused: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (host.parentNode !== el.current) el.current!.prepend(host);
  });
  return (
    <div ref={el} data-leaf={id} className="absolute inset-0">
      <div className={cn("pointer-events-none absolute inset-0 z-10 ring-1 ring-inset", focused ? "ring-primary/35" : "ring-transparent")} />
    </div>
  );
}

/** One pane (a shell, or the dev server's log) with its context menu. */
function PaneMenu({ dev, onFocus, term, act, children }: {
  dev: boolean;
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
        <div className="absolute inset-0" onFocusCapture={onFocus} onPointerDownCapture={onFocus}>
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-44" onCloseAutoFocus={(e) => { e.preventDefault(); term()?.focus(); }}>
        <Item keys={KEYS.right} onSelect={() => act("right")}>Split right</Item>
        <Item keys={KEYS.down} onSelect={() => act("down")}>Split down</Item>
        {!dev && <Item keys="" onSelect={() => act("dev")}>Show dev server</Item>}
        <ContextMenuSeparator />
        <Item keys={KEYS.copy} disabled={!selection} onSelect={() => { const s = term()?.getSelection(); if (s) void clip().writeText(s).catch(() => {}); }}>Copy</Item>
        {!dev && <Item keys={KEYS.paste} onSelect={() => void clip().readText().then((s) => { if (s) term()?.paste(s); }, () => {})}>Paste</Item>}
        <Item keys={KEYS.clear} onSelect={() => act("clear")}>Clear</Item>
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

function ShellTab({ title, selected, onSelect, onClose, onRename }: {
  title: string;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onRename: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const done = (save: boolean, value: string) => { setEditing(false); if (save) onRename(value); };
  return (
    <div
      role="tab"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={() => setEditing(true)}
      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onClose(); } }}
      className={cn(
        "group flex h-[22px] shrink-0 cursor-default items-center gap-0.5 rounded pr-0.5 pl-2 text-[12px] transition-colors select-none",
        selected ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {editing ? (
        <input
          autoFocus
          defaultValue={title}
          aria-label="Shell name"
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => done(true, e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") done(true, e.currentTarget.value);
            else if (e.key === "Escape") { e.stopPropagation(); done(false, ""); }
          }}
          onClick={(e) => e.stopPropagation()}
          className="w-24 bg-transparent outline-none"
          maxLength={40}
        />
      ) : (
        <span className="max-w-32 truncate">{title}</span>
      )}
      <button
        aria-label={`Close ${title}`}
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        className={cn(
          "grid size-4 place-items-center rounded-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
          selected ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

function IconButton({ label, keys, disabled, onClick, children }: { label: string; keys: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-6 shrink-0 text-muted-foreground hover:text-foreground [&_svg]:size-3.5" aria-label={label} disabled={disabled} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label} <span className="ml-1 opacity-60">{keys}</span></TooltipContent>
    </Tooltip>
  );
}
