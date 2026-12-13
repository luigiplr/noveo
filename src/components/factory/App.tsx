import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChatSkeleton, TerminalSkeleton } from "./LoadingSkeleton";
import { FxLogo } from "./FxLogo";
import { Wordmark } from "./Wordmark";
import { Eye, FileCode2, PictureInPicture2, Fullscreen, Maximize2, MessageSquare, Minimize2, Monitor, Moon, RotateCw, Settings2, Sun, SquareTerminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { prefs, reload, setLane, start, useFactory, type Lane } from "@/ui/factory";
import { modelLabel, providerLabel } from "@/ui/settings";
import { setupOf } from "./chat/setupCheck";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { FilesPane } from "./FilesPane";
import { PreviewPane } from "./PreviewPane";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { DeployButton } from "./deploy/DeployButton";
import { SettingsDialog } from "./SettingsDialog";
import { Notifications } from "./Notifications";
import { AboutButton, Welcome } from "./Welcome";
import { PopoutButton, PopoutSlot, PoppedStrip, ReopenHint } from "./PopoutPane";
import { DevtoolsButton, DevtoolsWindow } from "./DevtoolsPane";
import { isPopped, popOut, usePopouts, type PaneId } from "@/ui/popout";
import { useElapsed, useSeconds } from "./useElapsed";
import { NetworkRelayDialog } from "./NetworkRelayDialog";

// The heavy panes load when first shown, not with the page: Chat (assistant-ui, markdown) and
// the terminals (xterm.js, libfx's terminal). Each is fetched when the page is idle too.
const loadChat = () => import("./ChatPane");
const loadLinux = () => import("./LinuxPane");
const ChatPane = lazy(() => loadChat().then((m) => ({ default: m.ChatPane })));
const FxTerminalPane = lazy(() => import("./FxTerminalPane").then((m) => ({ default: m.FxTerminalPane })));
const LinuxPane = lazy(() => loadLinux().then((m) => ({ default: m.LinuxPane })));

type AgentView = "terminal" | "chat";
type Side = "left" | "right";
type SideTab = "preview" | "linux" | "files";
const VIEW_KEY = "factory.agentView";

let started = false;

/** A pane's own state that survives a reload. */
function usePref<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => prefs.get(key, fallback));
  return [v, (next: T) => { setV(next); prefs.set(key, next); }];
}

export function App() {
  const appUp = useAppUp();
  usePageTitle();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<"providers" | "network" | undefined>();
  const settings = useFactory((s) => s.settings);
  const [view, setView] = useState<AgentView>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY) as AgentView | null;
      if (saved) return saved;
    } catch {}
    return "chat";
  });
  const [tab, setTab] = usePref<SideTab>("tab", "preview");
  // "View log" and similar buttons ask for a tab by event: { tab: "linux", sub?: "devserver" }.
  // The Linux pane picks up `sub` from the same event.
  useEffect(() => {
    const open = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: SideTab }>).detail?.tab;
      if (tab) setTab(tab);
    };
    window.addEventListener("v0id:open-tab", open);
    return () => window.removeEventListener("v0id:open-tab", open);
  }, [setTab]);
  const [linuxSeen, setLinuxSeen] = useState(tab === "linux");
  const [chatSeen, setChatSeen] = useState(view === "chat");
  const [max, setMaxPref] = usePref<Side | null>("max", null);
  const [layout] = useState(() => prefs.get<Record<string, number> | null>("layout", null));
  const setMax = (f: (m: Side | null) => Side | null) => setMaxPref(f(prefs.get<Side | null>("max", null)));
  const toggleMax = (side: Side) => setMax((m) => (m === side ? null : side));

  // The right pane's tabs can pop out into their own windows (src/ui/popout.ts): a popped
  // tab gives way to the next one, the left pane takes the space once all three are out, and
  // a tab that comes back shows.
  const pops = usePopouts();
  const RIGHT: SideTab[] = ["preview", "linux", "files"];
  const rightOut = RIGHT.every((t) => pops.has(t));
  const tabNow = useRef(tab);
  tabNow.current = tab;
  const popTab = (kind?: "window" | "pip") => {
    void popOut(tabNow.current, kind).then((ok) => {
      const next = RIGHT.find((t) => !isPopped(t));
      if (ok && next) setTab(next);
    });
  };
  const poppedBefore = useRef(new Set<PaneId>());
  useEffect(() => {
    const now = new Set<PaneId>(RIGHT.filter((t) => pops.has(t)));
    for (const id of poppedBefore.current) if (!now.has(id)) setTab(id as SideTab);
    poppedBefore.current = now;
    if (now.has("linux")) setLinuxSeen(true);
  });

  // Cmd/Ctrl+Shift+F maximizes the pane that has focus (or restores it); Esc restores, unless a
  // terminal or the editor has focus (Esc means something there). Capture phase: xterm and
  // Monaco handle keys before they bubble.
  const popTabRef = useRef(popTab);
  popTabRef.current = popTab;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        const side = (el?.closest("[data-pane]") as HTMLElement | null)?.dataset.pane as Side | undefined;
        setMax((m) => (m ? null : side ?? "right"));
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "p") {
        // Cmd/Ctrl+Shift+P pops the right pane's tab into its own window.
        e.preventDefault();
        e.stopPropagation();
        popTabRef.current();
      } else if (e.key === "Escape" && !el?.closest(".xterm-host, .monaco-editor, [role=dialog], [role=menu]")) {
        setMax(() => null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (started) return;
    started = true;
    void start();
  }, []);
  useEffect(() => { if (tab === "linux") setLinuxSeen(true); }, [tab]);
  useEffect(() => { if (view === "chat") setChatSeen(true); }, [view]);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 3000));
    idle(() => { void loadChat(); void loadLinux(); }, { timeout: 15_000 });
  }, []);

  const pickView = (v: AgentView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full flex-col">
        <TopBar onOpenSettings={() => setSettingsOpen(true)} />
        <div className="flex min-h-0 flex-1">
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
          defaultLayout={layout ?? undefined}
          onLayoutChanged={(l) => prefs.set("layout", l)}
        >
          <ResizablePanel id="left" defaultSize="40%" minSize="26%" data-pane="left" data-pane-state={max === "right" && !rightOut ? "hidden" : max === "left" || rightOut ? "full" : undefined} className="flex min-w-0 flex-col">
            <PaneHeader>
              <HeaderTabs
                value={view}
                onChange={pickView}
                options={[["terminal", "fx", null], ["chat", "Chat", MessageSquare]]}
              />
              <button onClick={() => setSettingsOpen(true)} className="ml-auto h-7 min-w-0 truncate rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                {setupOf(settings) ? <><span className="mr-1.5 inline-block size-1.5 rounded-full bg-warn align-middle" aria-hidden />Choose a model</> : `${modelLabel(settings.model)} · ${providerLabel(settings)}`}
              </button>
              <MaxButton on={max === "left"} onClick={() => toggleMax("left")} />
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0" hidden={view !== "terminal"}>
                <Suspense fallback={<TerminalSkeleton />}><FxTerminalPane active={view === "terminal"} onOpenSettings={() => setSettingsOpen(true)} /></Suspense>
              </div>
              <div className="absolute inset-0" hidden={view !== "chat"}>
                <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={() => setSettingsOpen(true)} />}</Suspense>
              </div>
            </div>
          </ResizablePanel>
          <ResizableHandle className={cn((max || rightOut) && "hidden")} />
          <ResizablePanel id="right" defaultSize="60%" minSize="30%" data-pane="right" data-pane-state={max === "left" || rightOut ? "hidden" : max === "right" ? "full" : undefined} className="flex min-w-0 flex-col">
            <PaneHeader>
              {/* Nothing to switch between until Linux is up and the app has shown once: the
                  header keeps its height (no jump) and its controls fade in then. */}
              <div className={cn("flex min-w-0 flex-1 items-center transition-opacity duration-300", !appUp && "pointer-events-none opacity-0")} aria-hidden={!appUp}>
                <HeaderTabs
                  value={tab}
                  onChange={setTab}
                  options={[["preview", "Preview", Eye], ["linux", "Linux", SquareTerminal], ["files", "Files", FileCode2]]}
                  popped={pops.has}
                />
                {tab === "preview" ? <PreviewToolbar /> : <span className="flex-1" />}
                <PopoutButton id={pops.has(tab) ? null : tab} onPop={popTab} />
                <MaxButton on={max === "right"} onClick={() => toggleMax("right")} />
              </div>
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <PopoutSlot id="preview" className="absolute inset-0" hidden={tab !== "preview"} chrome={<PreviewToolbar />}><PreviewPane /></PopoutSlot>
              <PopoutSlot id="linux" className="absolute inset-0" hidden={tab !== "linux"}><Suspense fallback={null}>{linuxSeen && <LinuxPane active={tab === "linux" || pops.has("linux")} />}</Suspense></PopoutSlot>
              <PopoutSlot id="files" className="absolute inset-0" hidden={tab !== "files"}><FilesPane active={tab === "files" || pops.has("files")} /></PopoutSlot>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
        {rightOut && <PoppedStrip ids={RIGHT} />}
        </div>
      </div>
      <ReopenHint />
      <DevtoolsWindow />
      <SettingsDialog open={settingsOpen} onOpenChange={(o) => { setSettingsOpen(o); if (!o) setSettingsPage(undefined); }} page={settingsPage} />
      <NetworkRelayDialog onOpenSettings={() => { setSettingsPage("network"); setSettingsOpen(true); }} />
      <Toaster position="bottom-center" />
      <Notifications />
      <Welcome onOpenSettings={(page) => { setSettingsPage(page); setSettingsOpen(true); }} />
    </TooltipProvider>
  );
}

/** Both panes' headers: one height, one look. */
/** A pane's header row. It fades in once on first paint, with the pane's content (motion-safe only). */
function PaneHeader({ children }: { children: React.ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b pr-2 pl-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">{children}</div>;
}

function MaxButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  const Icon = on ? Minimize2 : Maximize2;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" onClick={onClick} aria-label={on ? "Restore pane" : "Maximize pane"}>
          <Icon className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{on ? "Restore (Esc)" : "Maximize (⌘⇧F)"}</TooltipContent>
    </Tooltip>
  );
}

/** Text tabs with a hairline under the active one, sitting on the header's bottom border. */
function HeaderTabs<T extends string>({ value, onChange, options, popped }: { value: T; onChange: (v: T) => void; options: Array<[T, string, LucideIcon | null]>; popped?: (v: T) => boolean }) {
  return (
    <div role="tablist" className="flex h-full shrink-0 items-stretch">
      {options.map(([v, label, Icon]) => {
        const on = value === v;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={cn(
              "relative flex items-center gap-1.5 px-2.5 text-[12.5px] font-medium outline-none transition-colors focus-visible:text-foreground",
              "after:absolute after:inset-x-2 after:-bottom-px after:h-px after:rounded-full after:transition-colors",
              on ? "text-foreground after:bg-foreground" : "text-muted-foreground after:bg-transparent hover:text-foreground",
            )}
          >
            {Icon ? (
              <>
                <Icon className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
                {label}
              </>
            ) : v === "terminal" ? (
              <>
                <SquareTerminal className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
                <FxLogo className="h-3" title={label} />
              </>
            ) : (
              label
            )}
            {popped?.(v) && <PictureInPicture2 className="size-3 opacity-60" aria-label="in its own window" />}
          </button>
        );
      })}
    </div>
  );
}

function TopBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3.5">
      <div className="flex items-center gap-2">
        <Mark />
        <Wordmark className="text-[13.5px] font-medium tracking-tight" />
      </div>
      <span className="text-[13px] text-border select-none">/</span>
      <ProjectSwitcher />
      <DeployButton />
      <Status />
      <div className="ml-auto flex items-center gap-0.5">
        <AboutButton />
        <ThemeToggle />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" onClick={onOpenSettings} aria-label="Settings">
              <Settings2 className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Model source</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}

/** v0id's mark: the empty-set sign. */
function Mark() {
  return (
    <svg viewBox="0 0 64 64" className="size-5 text-foreground" aria-hidden fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round">
      <circle cx="32" cy="32" r="17" />
      <path d="M47.5 8.5 16.5 55.5" />
    </svg>
  );
}

function Status() {
  const phase = useFactory((s) => s.phase);
  const busy = useFactory((s) => s.busy);
  const started = useFactory((s) => s.turnStartedAt);
  const activity = useFactory((s) => s.activity);
  const elapsed = useElapsed(started);

  // Only what a visitor cares about here: the agent at work, or something broken. How the
  // preview is starting up shows on the Turbopack toggle instead.
  let dot = "", label = "", detail = "";
  if (phase === "error") { dot = "bg-destructive"; label = "Couldn't start"; }
  else if (busy) { dot = "bg-agent animate-pulse"; label = "Building"; detail = `${elapsed}${activity ? ` · ${activity}` : ""}`; }
  if (!label) return null;

  return (
    <div className="ml-1 flex min-w-0 items-center gap-2 border-l pl-3 text-xs">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
      <span className="shrink-0 font-medium">{label}</span>
      {detail && <span className="truncate text-muted-foreground">{detail}</span>}
    </div>
  );
}

function ThemeToggle() {
  const { mode } = useTheme();
  const next: Record<ThemeMode, ThemeMode> = { system: "light", light: "dark", dark: "system" };
  const Icon = mode === "system" ? Monitor : mode === "light" ? Sun : Moon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" onClick={() => setThemeMode(next[mode])} aria-label={`Theme: ${mode}`}>
          <Icon className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Theme: {mode}</TooltipContent>
    </Tooltip>
  );
}

/** Turbopack's state as one dot: amber and breathing while it starts, a green ping when it's ready. */
function LaneDot({ warming, ready }: { warming: boolean; ready: boolean }) {
  const [justReady, setJustReady] = useState(false);
  const was = useRef(ready);
  useEffect(() => {
    if (ready && !was.current) { setJustReady(true); const t = setTimeout(() => setJustReady(false), 1600); was.current = ready; return () => clearTimeout(t); }
    was.current = ready;
  }, [ready]);
  return (
    <span className="relative grid size-1.5 place-items-center" aria-hidden>
      {justReady && <span className="absolute size-1.5 animate-ping rounded-full bg-ok" />}
      <span className={cn("size-1.5 rounded-full transition-colors duration-500", warming ? "animate-pulse bg-warn" : ready ? "bg-ok" : "bg-muted-foreground/40")} />
    </span>
  );
}

/** The tab's title follows the open project: "My app · vøid.dev" (ø, the Latin letter, like the wordmark). */
function usePageTitle() {
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name);
  useEffect(() => { document.title = name ? `${name} · vøid.dev` : "vøid.dev"; }, [name]);
}

/** True once Linux is up and the preview has loaded once; it stays true after that. */
function useAppUp() {
  const now = useFactory((s) => s.linuxReady && s.frame.loaded);
  const seen = useRef(false);
  if (now) seen.current = true;
  return seen.current;
}

function PreviewToolbar() {
  const viewing = useFactory((s) => s.viewing);
  const turboReady = useFactory((s) => s.turboReady);
  const linuxReady = useFactory((s) => s.linuxReady);
  const startedAt = useFactory((s) => (s.turboReady ? null : s.turboStartedAt));
  const warmSecs = useSeconds(startedAt);

  return (
    <div className="flex min-w-0 flex-1 items-center justify-end">
      <div className="flex shrink-0 items-center gap-1">
        {/* Only while the app's server starts: a quick preview shows meanwhile, then it switches by itself. */}
        {linuxReady && !turboReady && startedAt !== null && viewing === null && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="mr-1 flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-[12px] font-medium text-muted-foreground">
                <LaneDot warming ready={false} />
                <span className="text-shimmer">Starting</span>
                <span className="text-muted-foreground/70 tabular-nums">{Math.floor(warmSecs)}s</span>
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">Quick preview until the full app is ready.</TooltipContent>
          </Tooltip>
        )}
        <DevtoolsButton />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" onClick={reload} aria-label="Reload preview">
              <RotateCw className="size-3.5" strokeWidth={1.75} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Rebuild the preview</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              onClick={(e) => void e.currentTarget.ownerDocument.getElementById("preview-pane")?.requestFullscreen?.()}
              aria-label="Full screen preview"
            >
              <Fullscreen className="size-3.5" strokeWidth={1.75} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Full screen</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
