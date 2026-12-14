import "dockview-react/dist/styles/dockview.css";
import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import { DockviewReact, type DockviewApi, type DockviewReadyEvent, type DockviewTheme, type IDockviewPanel, type IDockviewPanelProps } from "dockview-react";
import { XTerm } from "./XTerm";
import { attachShell, type Attached } from "@/ui/linuxShell";
import { registerTerminal } from "@/ui/terminals";
import { useFactory } from "@/ui/factory";
import { watchLayout } from "@/ui/popout";
import * as D from "@/ui/termDock";
import { BootLogView } from "./BootLog";
import { DevServerView } from "./DevServerPane";
import { Spinner } from "@/components/ui/spinner";
import { Kbd } from "@/components/ui/kbd";
import { isPrefix, keyAction, type Action, type Arrow, type Prompt } from "./linuxTmux";
import { DockContext, Empty, GroupActions, GroupTools, KeysSheet, TermTab, type Dock } from "./LinuxTabs";
import { PaneMenu } from "./LinuxPaneMenu";

// The Linux tab's terminals, laid out by dockview: tabs across the top of each group (shells,
// the dev server, the boot log), groups split side by side or stacked, tabs dragged between them
// or to an edge to split. The ⌘ shortcuts work, and so do tmux's Ctrl-b prefix keys.

type Live = { term: Terminal; shell?: Attached };

/** What a terminal's panel needs from the pane. */
type Panels = {
  live: Map<string, Live>;
  onShell: (panelId: string, cwd: string | undefined, t: Terminal) => () => void;
  onDevTerm: (panelId: string, t: Terminal | null) => void;
  act: (a: Action, panelId?: string) => void;
  zoomed: () => boolean;
};
const PanelsContext = createContext<Panels | null>(null);

/** One tab's content: a shell, the dev server's log or the boot log, with its menu. */
function TermPanel({ api, params }: IDockviewPanelProps<D.Params>) {
  const p = use(PanelsContext)!;
  const linuxReady = useFactory((s) => s.linuxReady);
  const kind = params.kind;
  return (
    <div data-panel={api.id} className="relative h-full bg-term">
      <PaneMenu kind={kind} zoomed={p.zoomed} onFocus={() => { if (!api.isActive) api.setActive(); }} term={() => p.live.get(api.id)?.term} act={(a) => p.act(a, api.id)}>
        {kind === "dev" ? (
          <DevServerView onTerm={(t) => p.onDevTerm(api.id, t)} />
        ) : kind === "boot" ? (
          <BootLogView className="absolute inset-0" />
        ) : (
          <XTerm onReady={(t) => p.onShell(api.id, params.cwd, t)} onResize={() => p.live.get(api.id)?.shell?.resize()} />
        )}
      </PaneMenu>
      {kind === "shell" && !linuxReady && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-term text-xs text-muted-foreground">
          <span className="flex items-center gap-2"><Spinner /> Starting Linux…</span>
        </div>
      )}
    </div>
  );
}

const COMPONENTS = { term: TermPanel };
// Colours, sizes and the tab's look come from the tokens (style.css, .dockview-theme-noveo).
const THEME: DockviewTheme = { name: "noveo", className: "dockview-theme-noveo" };
const kindOf = (p: IDockviewPanel | undefined) => (p?.params as D.Params | undefined)?.kind;

/** The Linux tab's terminals. Every shell is its own shell in the guest. Mounted on first view and kept alive. */
export function LinuxPane({ active }: { active: boolean }) {
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [modes, setModes] = useState<Record<string, Attached["mode"]>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [keys, setKeys] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const live = useRef(new Map<string, Live>());
  const wantFocus = useRef<string | null>(null);
  const apiRef = useRef<DockviewApi | null>(null);
  const loadedFor = useRef(projectId);
  const loading = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The latest, for the handlers.
  const keyState = useRef({ armed, prompt, active });
  useLayoutEffect(() => { keyState.current = { armed, prompt, active }; });

  const save = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const a = apiRef.current;
      if (a && !loading.current) D.saveDock(loadedFor.current, a.toJSON());
    }, 300);
  }, []);

  const focusTerm = useCallback((panelId: string) => {
    const t = live.current.get(panelId)?.term;
    if (t) return void requestAnimationFrame(() => t.focus());
    wantFocus.current = panelId; // a shell: focused once it opens
    // A panel with no terminal (the boot log) takes focus itself, so the keys still reach us.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-panel="${panelId}"] [data-pane-body]`)?.focus({ preventScroll: true }));
  }, []);
  const refocus = useCallback(() => { const p = apiRef.current?.activePanel; if (p) focusTerm(p.id); }, [focusTerm]);

  // --- layout ---------------------------------------------------------------------------
  const load = useCallback((a: DockviewApi, id: string) => {
    loading.current = true;
    const seed = (seeds: D.Seed[]) => seeds.forEach((s, i) => a.addPanel({
      id: s.id, component: "term", title: s.title, params: s.params, inactive: i > 0,
      ...(i > 0 ? { position: { referencePanel: seeds[0]!.id, direction: "within" as const } } : {}),
    }));
    const saved = D.loadDock(id);
    if ("json" in saved) {
      try { a.fromJSON(saved.json); } catch { a.clear(); seed(D.freshSeeds()); }
    } else seed(saved.seeds);
    loading.current = false;
    save();
  }, [save]);

  const onReady = useCallback((e: DockviewReadyEvent) => {
    apiRef.current = e.api;
    setApi(e.api);
    load(e.api, loadedFor.current);
    setActiveId(e.api.activePanel?.id ?? null);
  }, [load]);

  useEffect(() => {
    if (!api) return;
    const subs = [
      api.onDidLayoutChange(save),
      api.onDidActivePanelChange((e) => {
        setActiveId(e.panel?.id ?? null);
        if (e.panel && keyState.current.active && !loading.current) focusTerm(e.panel.id);
      }),
    ];
    return () => { for (const s of subs) s.dispose(); };
  }, [api, save, focusTerm]);

  // Another project: its own layout, with fresh shells.
  useEffect(() => {
    if (!api || loadedFor.current === projectId) return;
    clearTimeout(saveTimer.current);
    loading.current = true;
    api.clear();
    loadedFor.current = projectId;
    load(api, projectId);
  }, [api, projectId, load]);

  useEffect(() => { if (active) refocus(); }, [active, activeId, refocus]);

  // Sized from here too: in a pop-out window dockview's own observer, made by this page, may miss it.
  useEffect(() => {
    const el = root.current;
    if (!el || !api) return;
    return watchLayout(el, () => { if (el.clientWidth && el.clientHeight) api.layout(el.clientWidth, el.clientHeight); });
  }, [api]);

  // --- actions --------------------------------------------------------------------------
  const addShell = useCallback((position: Parameters<DockviewApi["addPanel"]>[0]["position"], cwd?: string) => {
    const a = apiRef.current;
    if (!a) return;
    const id = D.uid();
    a.addPanel({ id, component: "term", title: D.shellName(a.panels.map((p) => p.title ?? "")), params: { kind: "shell", ...(cwd ? { cwd } : {}) }, ...(position ? { position } : {}) });
    focusTerm(id);
  }, [focusTerm]);

  /** The dev server's or the boot log's tab, opened again if it was closed: in `groupId`, or beside `beside`. */
  const openView = useCallback((view: D.View, groupId?: string, beside?: IDockviewPanel) => {
    const a = apiRef.current;
    if (!a) return;
    const there = a.panels.find((p) => kindOf(p) === view);
    if (there) { there.api.setActive(); return focusTerm(there.id); }
    const id = D.uid();
    const group = groupId ?? a.activeGroup?.id;
    const position = beside ? { referencePanel: beside, direction: "right" as const } : group ? { referenceGroup: group } : undefined;
    a.addPanel({ id, component: "term", title: D.NAMES[view], params: { kind: view }, ...(position ? { position } : {}) });
    focusTerm(id);
  }, [focusTerm]);

  const act = useCallback((action: Action, panelId?: string) => {
    const a = apiRef.current;
    if (!a) return;
    const p = (panelId ? a.getPanel(panelId) : undefined) ?? a.activePanel;
    if (action === "add" || !p) {
      if (action === "dev") return openView("dev");
      if (action === "add" || action === "right" || action === "down") addShell(p ? { referenceGroup: p.group } : undefined);
      return;
    }
    const params = p.params as D.Params | undefined;
    if (action === "right" || action === "down") {
      addShell({ referencePanel: p, direction: action === "right" ? "right" : "below" }, params?.kind === "shell" ? params.cwd : undefined);
    } else if (action === "dev") openView("dev", undefined, p);
    else if (action === "close") p.api.close();
    else if (action === "zoom") {
      if (a.hasMaximizedGroup()) a.exitMaximizedGroup();
      else if (a.groups.length > 1) a.maximizeGroup(p);
      focusTerm(p.id);
    } else {
      live.current.get(p.id)?.term.clear();
      focusTerm(p.id);
    }
  }, [addShell, openView, focusTerm]);

  const moveFocus = useCallback((dir: Arrow | "next") => {
    const a = apiRef.current;
    const g = a?.activeGroup;
    if (!a || !g || a.hasMaximizedGroup()) return;
    const to = dir === "next" ? a.groups[(a.groups.indexOf(g) + 1) % a.groups.length] : a.adjacentGroupInDirection(g, dir);
    const p = to && to !== g ? to.activePanel : undefined;
    if (p) { p.api.setActive(); focusTerm(p.id); }
  }, [focusTerm]);

  const confirmClose = useCallback((what: "tab" | "split") => {
    const a = apiRef.current;
    const p = a?.activePanel;
    if (!a || !p) return;
    if (what === "tab" || p.group.panels.length < 2) setPrompt({ kind: "confirm", text: `Close ${p.title ?? "this tab"}?`, yes: () => p.api.close() });
    else setPrompt({ kind: "confirm", text: "Close this split and its tabs?", yes: () => a.removeGroup(p.group) });
  }, []);

  /** The key after Ctrl-b, as tmux's default bindings have it. */
  const prefixKey = useCallback((e: KeyboardEvent) => {
    const a = apiRef.current;
    const g = a?.activeGroup;
    const tabs = g?.panels ?? [];
    const i = g?.activePanel ? tabs.indexOf(g.activePanel) : -1;
    const go = (p: IDockviewPanel | undefined) => { if (p) { p.api.setActive(); focusTerm(p.id); } };
    const k = e.key;
    if (e.ctrlKey && k.toLowerCase() === "b") {
      // Ctrl-b twice: the program in the pane gets one.
      const p = a?.activePanel;
      if (p) live.current.get(p.id)?.term.input("\x02");
    } else if (k === "c") act("add");
    else if (k === "%") act("right");
    else if (k === '"') act("down");
    else if (k.startsWith("Arrow")) moveFocus(k.slice(5).toLowerCase() as Arrow);
    else if (k === "o") moveFocus("next");
    else if (k === "x") confirmClose("tab");
    else if (k === "&") confirmClose("split");
    else if ((k === "n" || k === "p") && tabs.length) go(tabs[(i + (k === "n" ? 1 : tabs.length - 1)) % tabs.length]);
    else if (/^[0-9]$/.test(k)) go(tabs[+k]);
    else if (k === "," && a?.activePanel) setRenaming(a.activePanel.id);
    else if (k === "z") act("zoom");
  }, [act, moveFocus, confirmClose, focusTerm]);

  // Keys, while focus is in this pane (on this page or in its pop-out). Capture phase: xterm
  // would take them first.
  useEffect(() => {
    const el = root.current!;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input")) return; // the rename field has its own
      if (["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(e.key)) return;
      const { armed, prompt } = keyState.current;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (prompt) {
        stop();
        setPrompt(null);
        if (e.key === "y" || e.key === "Y") prompt.yes();
        refocus();
        return;
      }
      if (armed) { stop(); setArmed(false); if (e.key !== "Escape") prefixKey(e); return; }
      if (isPrefix(e)) { stop(); setArmed(true); return; }
      const k = keyAction(e);
      if (!k) return;
      stop();
      if (k.startsWith("focus-")) moveFocus(k.slice(6) as Arrow);
      else act(k as Action);
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, [act, moveFocus, prefixKey, refocus]);

  // --- terminals --------------------------------------------------------------------------
  const onShell = useCallback((panelId: string, cwd: string | undefined, t: Terminal) => {
    const entry: Live = { term: t };
    live.current.set(panelId, entry);
    if (wantFocus.current === panelId) { wantFocus.current = null; t.focus(); }
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unregister = registerTerminal(panelId, t); // agents read it as /tmp/noveo/terminal.log (guestLogs.ts)
    // The folder it is in, kept for the next visit: looked up shortly after each command.
    const sub = t.onData((d) => {
      if (!d.includes("\r")) return;
      clearTimeout(timer);
      timer = setTimeout(() => void entry.shell?.cwd().then((c) => {
        const p = apiRef.current?.getPanel(panelId);
        if (!c || gone || !p || (p.params as D.Params | undefined)?.cwd === c) return;
        p.api.updateParameters({ ...p.params, cwd: c });
        save();
      }), 800);
    });
    void attachShell(t, {
      cwd,
      onExit: () => apiRef.current?.getPanel(panelId)?.api.close(), // `exit` closes the tab
    }).then((sh) => {
      if (gone) return sh.dispose();
      entry.shell = sh;
      setModes((m) => ({ ...m, [panelId]: sh.mode }));
      sh.resize();
    }, (e) => { if (!gone) t.write(`\x1b[31m${String((e as Error)?.message ?? e)}\x1b[0m\r\n`); });
    return () => {
      gone = true;
      clearTimeout(timer);
      unregister();
      sub.dispose();
      entry.shell?.dispose();
      live.current.delete(panelId);
    };
  }, [save]);

  const onDevTerm = useCallback((panelId: string, t: Terminal | null) => {
    if (!t) return void live.current.delete(panelId);
    live.current.set(panelId, { term: t });
    if (wantFocus.current === panelId) { wantFocus.current = null; t.focus(); }
  }, []);

  const zoomed = useCallback(() => !!apiRef.current?.hasMaximizedGroup(), []);
  // oxlint-disable-next-line react/refs -- `live` is read in handlers only, never while rendering
  const panels = useMemo<Panels>(() => ({ live: live.current, onShell, onDevTerm, act, zoomed }), [onShell, onDevTerm, act, zoomed]);
  const dock = useMemo<Dock>(() => ({
    act,
    openView: (view, groupId) => openView(view, groupId),
    renaming,
    rename: setRenaming,
    renamed: (panelId, title) => {
      setRenaming(null);
      const p = apiRef.current?.getPanel(panelId);
      if (p && title?.trim()) { p.api.setTitle(title.trim()); save(); }
      refocus();
    },
    armed,
    lineMode: activeId ? modes[activeId] === "line" : false,
    // After the menu that opens it has closed, or Radix leaves the page inert.
    showKeys: () => requestAnimationFrame(() => setKeys(true)),
    done: refocus,
  }), [act, openView, renaming, armed, activeId, modes, refocus, save]);

  return (
    // Clipped, not hidden: a focused terminal (xterm's textarea) can still scroll a hidden box,
    // and the whole side with it. Each terminal scrolls inside its own panel.
    <div ref={root} className="relative h-full min-h-0 overflow-clip bg-term">
      <PanelsContext value={panels}>
        <DockContext value={dock}>
          <DockviewReact
            theme={THEME}
            components={COMPONENTS}
            defaultTabComponent={TermTab}
            leftHeaderActionsComponent={GroupActions}
            rightHeaderActionsComponent={GroupTools}
            watermarkComponent={Empty}
            // Hidden tabs stay mounted: each is a live shell.
            defaultRenderer="always"
            // Its keys (Ctrl+[ is Escape in a shell) would take the terminal's.
            keyboardNavigation={false}
            disableFloatingGroups
            onReady={onReady}
          />
        </DockContext>
      </PanelsContext>
      {prompt && (
        <div className="absolute inset-x-0 top-0 z-40 flex h-9 items-center gap-2 border-b bg-surface px-3 text-ui">
          <span className="size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
          <span className="truncate">{prompt.text}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Kbd>y</Kbd> or <Kbd>n</Kbd></span>
        </div>
      )}
      <KeysSheet open={keys} onOpenChange={setKeys} onDone={refocus} />
    </div>
  );
}
