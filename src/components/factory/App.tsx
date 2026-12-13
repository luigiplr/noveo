import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChatSkeleton, TerminalSkeleton } from "./LoadingSkeleton";
import { FxLogo } from "./FxLogo";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";
import { CodeXml, Eye, PictureInPicture2, Fullscreen, Maximize2, MessageSquare, Minimize2, Monitor, Moon, RotateCw, Settings2, Sun, SquareTerminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { prefs, reload, setLane, start, useFactory, type Lane } from "@/ui/factory";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { FilesPane } from "./FilesPane";
import { PreviewPane } from "./PreviewPane";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { DeployButton } from "./deploy/DeployButton";
import { SettingsDialog, type SettingsPage } from "./SettingsDialog";
import { Notifications } from "./Notifications";
import { AboutButton, Welcome } from "./Welcome";
import { PopoutButton, PopoutSlot, PoppedStrip, ReopenHint } from "./PopoutPane";
import { DevtoolsButton, DevtoolsWindow } from "./DevtoolsPane";
import { PickButton } from "./PickButton";
import { CommentsButtons } from "./comments/CommentsToolbar";
import { DeviceToggle } from "./DeviceToggle";
import { isPopped, popOut, usePopouts, type PaneId } from "@/ui/popout";
import { useSeconds } from "./useElapsed";
import { NetworkRelayDialog } from "./NetworkRelayDialog";
import { ClearProjectDialog } from "./ClearProjectDialog";
import { HistoryButton, HistoryPanel, ViewingBanner } from "./HistoryPanel";
import { setHistoryOpen } from "@/ui/checkpoints";
import { OPEN_SETTINGS_EVENT } from "@/backend/command";
import { LiveBar, ShareButton } from "./collab/People";
import { FollowButton } from "./collab/Pointers";
import { JoinDialog, LeaveDialog } from "./collab/JoinDialog";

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

/** A phone-sized window: one pane at a time, the views as tabs under the top bar (MobileShell). */
const MOBILE = "(max-width: 767px)";
function useMobile() {
  const [on, setOn] = useState(() => typeof matchMedia === "function" && matchMedia(MOBILE).matches);
  useEffect(() => {
    const mq = matchMedia(MOBILE);
    const change = () => setOn(mq.matches);
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, []);
  return on;
}

type MobileTab = "chat" | SideTab;

export function App() {
  const appUp = useAppUp();
  const mobile = useMobile();
  const [mtab, setMtab] = usePref<MobileTab>("mtab", "chat");
  usePageTitle();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | undefined>();
  const [view, setView] = useState<AgentView>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY) as AgentView | null;
      if (saved) return saved;
    } catch {}
    return "chat";
  });
  const [tab, setTab] = usePref<SideTab>("tab", "preview");
  // /backend and the like open Settings on a page: { page: "backend" }.
  useEffect(() => {
    const open = (e: Event) => { setSettingsPage((e as CustomEvent<{ page?: SettingsPage }>).detail?.page); setSettingsOpen(true); };
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);
  // "View log" and similar buttons ask for a tab by event: { tab: "linux", sub?: "devserver" }.
  // The Linux pane picks up `sub` from the same event.
  useEffect(() => {
    const open = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: SideTab }>).detail?.tab;
      if (tab) { setTab(tab); setMtab(tab); }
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
  useEffect(() => { if (tab === "linux" || (mobile && mtab === "linux")) setLinuxSeen(true); }, [tab, mobile, mtab]);
  useEffect(() => { if (view === "chat" || (mobile && mtab === "chat")) setChatSeen(true); }, [view, mobile, mtab]);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 3000));
    idle(() => { void loadChat(); void loadLinux(); }, { timeout: 15_000 });
  }, []);

  const pickView = (v: AgentView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  const openSettings = () => setSettingsOpen(true);
  const dialogs = (
    <>
      <ReopenHint />
      <DevtoolsWindow />
      <SettingsDialog open={settingsOpen} onOpenChange={(o) => { setSettingsOpen(o); if (!o) setSettingsPage(undefined); }} page={settingsPage} />
      <NetworkRelayDialog onOpenSettings={() => { setSettingsPage("network"); setSettingsOpen(true); }} />
      <ClearProjectDialog />
      <Toaster position={mobile ? "top-center" : "bottom-center"} />
      <Notifications />
      <Welcome onOpenSettings={(page) => { setSettingsPage(page); setSettingsOpen(true); }} />
      <JoinDialog />
      <LeaveDialog />
    </>
  );

  if (mobile) {
    return (
      <TooltipProvider delayDuration={400}>
        <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
          <MobileTopBar onOpenSettings={openSettings} />
          <MobileTabs value={mtab} onChange={setMtab} appUp={appUp} />
          {mtab === "preview" && <div className="flex h-11 shrink-0 items-center border-b px-2"><PreviewToolbar /></div>}
          {mtab !== "chat" && <ViewingBanner />}
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0" hidden={mtab !== "chat"}>
              <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={openSettings} />}</Suspense>
            </div>
            <div className="absolute inset-0" hidden={mtab !== "preview"}><PreviewPane /></div>
            <div className="absolute inset-0" hidden={mtab !== "linux"}><Suspense fallback={null}>{linuxSeen && <LinuxPane active={mtab === "linux"} />}</Suspense></div>
            <div className="absolute inset-0" hidden={mtab !== "files"}><FilesPane active={mtab === "files"} /></div>
            {/* Over every tab; a picked version shows in the preview, so the panel steps aside. */}
            <HistoryPanel onView={() => { setHistoryOpen(false); setMtab("preview"); }} />
          </div>
        </div>
        {dialogs}
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full flex-col">
        <TopBar onOpenSettings={openSettings} />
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
              <span className="flex-1" />
              <HistoryButton />
              <MaxButton on={max === "left"} onClick={() => toggleMax("left")} />
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0" hidden={view !== "terminal"}>
                <Suspense fallback={<TerminalSkeleton />}><FxTerminalPane active={view === "terminal"} onOpenSettings={() => setSettingsOpen(true)} /></Suspense>
              </div>
              <div className="absolute inset-0" hidden={view !== "chat"}>
                <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={() => setSettingsOpen(true)} />}</Suspense>
              </div>
              <HistoryPanel onView={() => setTab("preview")} />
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
                  options={[["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml]]}
                  popped={pops.has}
                />
                {tab === "preview" ? <PreviewToolbar /> : <span className="flex-1" />}
                <PopoutButton id={pops.has(tab) ? null : tab} onPop={popTab} />
                <MaxButton on={max === "right"} onClick={() => toggleMax("right")} />
              </div>
            </PaneHeader>
            <ViewingBanner />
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
      {dialogs}
    </TooltipProvider>
  );
}

/** The phone's top bar: the mark, the project, Deploy and Settings, clear of the notch. */
function MobileTopBar({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <header className="flex shrink-0 items-center gap-1 pt-[env(safe-area-inset-top)] pr-1.5 pl-3.5">
      <div className="flex h-13 min-w-0 flex-1 items-center gap-1.5">
        <a href="/" aria-label="Noveo home" className="grid size-9 shrink-0 place-items-center rounded-md outline-none transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring/50">
          <Mark className="size-[22px] text-foreground" color />
        </a>
        <div className="min-w-0 [&_button]:text-[15px] [&_button]:font-semibold"><ProjectSwitcher /></div>
      </div>
      <div className="[&_button]:h-8 [&_button]:rounded-full [&_button]:border [&_button]:px-3 [&_button]:text-foreground"><DeployButton /></div>
      <HistoryButton className="size-11 [&_svg]:size-[18px]" />
      <Button variant="ghost" size="icon" className="size-11 text-muted-foreground hover:text-foreground" onClick={onOpenSettings} aria-label="Settings">
        <Settings2 className="size-[18px]" />
      </Button>
    </header>
  );
}

/** The four views, one at a time: labelled tabs with a line under the open one. A dot on Chat while the agent works elsewhere. */
function MobileTabs({ value, onChange, appUp }: { value: MobileTab; onChange: (v: MobileTab) => void; appUp: boolean }) {
  const busy = useFactory((s) => s.busy);
  const tabs: Array<[MobileTab, string, LucideIcon]> = [["chat", "Chat", MessageSquare], ["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml]];
  return (
    <div role="tablist" aria-label="Views" className="grid shrink-0 grid-cols-4 border-b px-1.5">
      {tabs.map(([v, label, Icon]) => {
        const on = value === v;
        const waiting = v !== "chat" && !appUp;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            disabled={waiting}
            onClick={() => onChange(v)}
            className={cn(
              "relative flex h-11 items-center justify-center gap-1.5 text-[13.5px] outline-none transition-colors focus-visible:bg-accent disabled:opacity-40",
              on ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-[15px]" strokeWidth={1.8} />
            {label}
            {v === "chat" && busy && !on && <span className="size-1.5 rounded-full bg-agent ring-3 ring-agent/15" aria-label="Working" />}
            {on && <span aria-hidden className="absolute inset-x-3.5 -bottom-px h-0.5 rounded-full bg-foreground" />}
          </button>
        );
      })}
    </div>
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
    // A segmented control: the tabs sit in a quiet track, the open one raised in it.
    <div role="tablist" className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5 dark:bg-muted/40">
      {options.map(([v, label, Icon]) => {
        const on = value === v;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={cn(
              "flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium outline-none transition-[color,background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring/50",
              on ? "bg-background text-foreground shadow-xs dark:bg-accent" : "text-muted-foreground hover:text-foreground",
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
      <a href="/" aria-label="Noveo home" className="-mx-1 flex items-center gap-2 rounded-md px-1 py-0.5 outline-none transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring/50">
        <Mark className="size-5 text-foreground" color />
        <Wordmark className="text-[13.5px] font-medium tracking-tight" />
      </a>
      <span className="text-[13px] text-border select-none">/</span>
      <ProjectSwitcher />
      <DeployButton />
      <Status />
      <div className="ml-auto flex items-center gap-0.5">
        <div className="mr-2 flex items-center gap-2.5"><LiveBar /><ShareButton /></div>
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

/** Only when something is broken: the agent at work already shows in the chat and on the preview. */
function Status() {
  const phase = useFactory((s) => s.phase);
  if (phase !== "error") return null;
  return (
    <div className="ml-1 flex min-w-0 items-center gap-2 border-l pl-3 text-xs">
      <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
      <span className="shrink-0 font-medium">Couldn't start</span>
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

/** The tab's title follows the open project: "My app · noveo.dev". */
function usePageTitle() {
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name);
  useEffect(() => { document.title = name ? `${name} · noveo.dev` : "noveo.dev"; }, [name]);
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
        <FollowButton />
        <DeviceToggle />
        <PickButton />
        <CommentsButtons />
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
