import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Terminal } from "@xterm/xterm";
import { Plus } from "lucide-react";
import { XTerm } from "./XTerm";
import { attachShell, type Attached } from "@/ui/linuxShell";
import { registerTerminal } from "@/ui/terminals";
import { useFactory } from "@/ui/factory";
import { watchLayout } from "@/ui/popout";
import * as T from "@/ui/termLayout";
import { BootLogView } from "./BootLog";
import { DevServerView } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { isPrefix, keyAction, type Action, type Arrow, type Prompt } from "./linuxTmux";
import { TabBar } from "./LinuxTabBar";
import { PaneMenu, Slot, SplitView } from "./LinuxSplits";

// The Linux tab's terminals: tabs across the top (shells, the dev server, the boot log), each
// tab split into panes. The ⌘ shortcuts work, and so do tmux's Ctrl-b prefix keys.

type Live = { term: Terminal; shell?: Attached };

/**
 * The Linux tab: tabs (shells, the dev server, the boot log) split into panes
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
  // The latest, for the handlers.
  const current = useRef(layout);
  const keyState = useRef({ armed, prompt });
  useLayoutEffect(() => {
    current.current = layout;
    keyState.current = { armed, prompt };
  });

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

  const confirmClose = useCallback((what: "pane" | "tab") => {
    const l = current.current;
    const t = l.tabs.find((x) => x.id === l.active);
    if (!t) return;
    if (what === "tab" || T.leaves(t.root).length < 2) setPrompt({ kind: "confirm", text: `Close ${t.title}?`, yes: () => setLayout((x) => T.closeTab(x, t.id)) });
    else setPrompt({ kind: "confirm", text: "Close this pane?", yes: () => act("close") });
  }, [act]);

  const closeTab = useCallback((tabId: string) => {
    const next = T.closeTab(current.current, tabId);
    setLayout(next);
    const t = next.tabs.find((x) => x.id === next.active);
    if (t) focusTerm(t.focus);
  }, [focusTerm]);

  /** The dev server's or the boot log's tab, opened again if it was closed. */
  const openView = useCallback((view: T.View) => {
    const l = current.current;
    const t = l.tabs.find((x) => T.leaves(x.root).some((y) => y.view === view));
    if (t) return selectTab(t.id);
    const next = T.addTab(l, undefined, view);
    setLayout(next);
    focusTerm(next.tabs.at(-1)!.focus);
  }, [focusTerm, selectTab]);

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
    else if (k === "&") confirmClose("tab");
    else if ((k === "n" || k === "p") && l.tabs.length) selectTab(l.tabs[(i + (k === "n" ? 1 : l.tabs.length - 1)) % l.tabs.length]!.id);
    else if (/^[0-9]$/.test(k) && l.tabs[+k]) selectTab(l.tabs[+k]!.id);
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
      <TabBar
        layout={layout}
        armed={armed}
        prompt={prompt}
        lineMode={lineMode}
        onSelect={selectTab}
        onClose={closeTab}
        onOpen={openView}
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
      <div className="relative min-h-0 flex-1">
        {/* oxlint-disable-next-line react/refs -- hostFor's detached nodes keep each terminal alive as panes move: a cache, not state */}
        {layout.tabs.map((t) => {
          const many = T.leaves(t.root).length > 1;
          const z = zoom[t.id] && T.leaves(t.root).some((x) => x.id === zoom[t.id]) ? zoom[t.id]! : null;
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
            <span className="flex items-center gap-2"><Spinner /> Starting Linux…</span>
          </div>
        )}
      </div>
      {/* oxlint-disable-next-line react/refs -- hostFor, as above */}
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
