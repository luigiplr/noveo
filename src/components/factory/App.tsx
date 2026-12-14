import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChatSkeleton, TerminalSkeleton } from "./LoadingSkeleton";
import { HeaderTabs, PaneHeader } from "./PaneHeader";
import { Mark } from "./Mark";
import { Wordmark } from "./Wordmark";
import { CodeXml, Eye, Maximize2, MessageSquare, Minimize2, Monitor, Moon, RefreshCcw, Settings2, SlidersHorizontal, Sun, SquareTerminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { openRoute, prefs, reload, restartPreview, setLane, start, useFactory, type Lane } from "@/ui/factory";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { FilesPane } from "./FilesPane";
import { ProjectPreview, ProjectToolbar } from "./wp/ProjectPreview";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { DeployButton } from "./deploy/DeployButton";
import { AccountMenu } from "./account/AccountMenu";
import { SettingsDialog, type SettingsPage } from "./SettingsDialog";
import { Notifications } from "./Notifications";
import { AboutButton, Invite, Welcome } from "./Welcome";
import { PopoutSlot, PoppedStrip, ReopenHint } from "./PopoutPane";
import { AddressField, FullscreenButton, WindowMenu } from "./PreviewBar";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { setDeviceView, useDeviceView, type Device } from "@/ui/previewDevice";
import { DevtoolsWindow } from "./DevtoolsPane";
import { PickButton } from "./PickButton";
import { CommentsButtons } from "./comments/CommentsToolbar";
import { DeviceToggle } from "./DeviceToggle";
import { bringBack, isPopped, popOut, usePopouts, type PaneId } from "@/ui/popout";
import { useSeconds } from "./useElapsed";
import { NetworkRelayDialog } from "./NetworkRelayDialog";
import { ClearProjectDialog } from "./ClearProjectDialog";
import { HistoryButton, HistoryPanel, ViewingBanner } from "./HistoryPanel";
import { setHistoryOpen } from "@/ui/checkpoints";
import { OPEN_SETTINGS_EVENT } from "@/backend/command";
import { LiveBar, ShareButton } from "./collab/People";
import { FollowButton } from "./collab/Pointers";
import { JoinDialog, LeaveDialog } from "./collab/JoinDialog";
import { StatusDot } from "@/components/ui/status-dot";
import { ExtensionPaneSlots, PackageDialogs, PackagesButton, paneTabs, useExtensionPanes } from "./packages/AppParts";

// The heavy panes load when first shown, not with the page: Chat (assistant-ui, markdown) and
// the terminals (xterm.js, libfx's terminal). Each is fetched when the page is idle too.
const loadChat = () => import("./ChatPane");
const loadLinux = () => import("./LinuxPane");
const ChatPane = lazy(() => loadChat().then((m) => ({ default: m.ChatPane })));
const FxTerminalPane = lazy(() => import("./FxTerminalPane").then((m) => ({ default: m.FxTerminalPane })));
const LinuxPane = lazy(() => loadLinux().then((m) => ({ default: m.LinuxPane })));

type AgentView = "terminal" | "chat";
type Side = "left" | "right";
type SideTab = "preview" | "linux" | "files" | `ext:${string}`;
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
  const panes = useExtensionPanes();
  // A package's pane that went away (turned off, removed) gives its place back to the preview.
  useEffect(() => { if (panes && tab.startsWith("ext:") && !panes.some((p) => p.key === tab)) setTab("preview"); });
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
      <Invite />
      <JoinDialog />
      <LeaveDialog />
      <PackageDialogs />
    </>
  );

  if (mobile) {
    return (
      <TooltipProvider delayDuration={400}>
        <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
          <MobileTopBar onOpenSettings={openSettings} />
          <MobileTabs value={mtab} onChange={setMtab} appUp={appUp} />
          {mtab === "preview" && <div className="@container flex h-11 shrink-0 items-center border-b px-2"><ProjectToolbar next={<PreviewToolbar />} /></div>}
          {mtab !== "chat" && <ViewingBanner />}
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0" hidden={mtab !== "chat"}>
              <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={openSettings} />}</Suspense>
            </div>
            <div className="absolute inset-0" hidden={mtab !== "preview"}><ProjectPreview /></div>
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
        <TopBar onOpenSettings={openSettings} onOpenAccount={(page) => { setSettingsPage(page); setSettingsOpen(true); }} />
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
              <div className={cn("@container flex min-w-0 flex-1 items-center transition-opacity duration-300", !appUp && "pointer-events-none opacity-0")} aria-hidden={!appUp}>
                <HeaderTabs
                  value={tab}
                  onChange={setTab}
                  options={[["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml], ...paneTabs(panes)]}
                  popped={pops.has}
                  compact
                />
                {tab === "preview" ? <ProjectToolbar next={<PreviewToolbar />} /> : <span className="flex-1" />}
                <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
                <WindowMenu maxed={max === "right"} onMax={() => toggleMax("right")} canPop={!pops.has(tab)} onPop={popTab} preview={tab === "preview"} />
              </div>
            </PaneHeader>
            <ViewingBanner />
            <div className="relative min-h-0 flex-1">
              <PopoutSlot id="preview" className="absolute inset-0" hidden={tab !== "preview"} chrome={<><ProjectToolbar next={<PreviewToolbar />} /><FullscreenButton /></>}><ProjectPreview /></PopoutSlot>
              <PopoutSlot id="linux" className="absolute inset-0" hidden={tab !== "linux"}><Suspense fallback={null}>{linuxSeen && <LinuxPane active={tab === "linux" || pops.has("linux")} />}</Suspense></PopoutSlot>
              <PopoutSlot id="files" className="absolute inset-0" hidden={tab !== "files"}><FilesPane active={tab === "files" || pops.has("files")} /></PopoutSlot>
              <ExtensionPaneSlots panes={panes} tab={tab} popped={pops.has} />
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
        <div className="min-w-0 [&_button]:text-title [&_button]:font-semibold"><ProjectSwitcher /></div>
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
              "relative flex h-11 items-center justify-center gap-1.5 text-ui outline-none transition-colors focus-visible:bg-accent disabled:opacity-40",
              on ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-[15px]" strokeWidth={1.8} />
            {label}
            {v === "chat" && busy && !on && <StatusDot tone="agent" label="Working" className="ring-3 ring-agent/15" />}
            {on && <span aria-hidden className="absolute inset-x-3.5 -bottom-px h-0.5 rounded-full bg-foreground" />}
          </button>
        );
      })}
    </div>
  );
}

/** Both panes' headers: one height, one look. */
/** A pane's header row. It fades in once on first paint, with the pane's content (motion-safe only). */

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


function TopBar({ onOpenSettings, onOpenAccount }: { onOpenSettings: () => void; onOpenAccount: (page: "account" | "billing") => void }) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3.5">
      <a href="/" aria-label="Noveo home" className="-mx-1 flex items-center gap-2 rounded-md px-1 py-0.5 outline-none transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring/50">
        <Mark className="size-5 text-foreground" color />
        <Wordmark className="text-ui font-medium tracking-tight" />
      </a>
      <span className="text-ui text-border select-none">/</span>
      <ProjectSwitcher />
      <DeployButton />
      <Status />
      <div className="ml-auto flex items-center gap-0.5">
        <div className="mr-2 flex items-center gap-2.5"><LiveBar /><ShareButton /></div>
        <AboutButton />
        <PackagesButton />
        <ThemeToggle />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" onClick={onOpenSettings} aria-label="Settings">
              <Settings2 className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Model source</TooltipContent>
        </Tooltip>
        <AccountMenu onOpen={onOpenAccount} />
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
      <StatusDot tone="error" />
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
  // A WordPress project's preview is the WordPress host's (src/wp/), up once Linux is.
  const now = useFactory((s) => s.linuxReady && (s.frame.loaded || s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress"));
  const seen = useRef(false);
  if (now) seen.current = true;
  return seen.current;
}

/**
 * A Next.js (or other framework) project's page controls: its address with rebuild at the end,
 * then the tools used while working on it. DevTools, restarting the dev server and the preview
 * size live in one menu; the size toggle also shows in the bar unless the pane is narrow.
 */
function PreviewToolbar() {
  const viewing = useFactory((s) => s.viewing);
  const turboReady = useFactory((s) => s.turboReady);
  const linuxReady = useFactory((s) => s.linuxReady);
  const path = useFactory((s) => s.framePath);
  const startedAt = useFactory((s) => (s.turboReady ? null : s.turboStartedAt));
  const warmSecs = useSeconds(startedAt);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 pl-2">
      <AddressField id="preview-path" value={path} onGo={openRoute} onReload={reload} reloadLabel="Rebuild the preview" disabled={!linuxReady} />
      <div className="flex shrink-0 items-center gap-1">
        {/* Only while the app's server starts: a quick preview shows meanwhile, then it switches by itself. */}
        {linuxReady && !turboReady && startedAt !== null && viewing === null && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-xs font-medium text-muted-foreground">
                <LaneDot warming ready={false} />
                <span className="text-shimmer @max-[640px]:hidden">Starting</span>
                <span className="text-muted-foreground/70 tabular-nums">{Math.floor(warmSecs)}s</span>
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">Quick preview until the full app is ready.</TooltipContent>
          </Tooltip>
        )}
        <FollowButton />
        <div className="@max-[640px]:hidden"><DeviceToggle /></div>
        <PickButton />
        <CommentsButtons />
        <PreviewMenu />
      </div>
    </div>
  );
}

/** The preview's less used tools: DevTools, restarting the dev server, and the preview size. */
function PreviewMenu() {
  const devtools = usePopouts().has("devtools");
  const linuxReady = useFactory((s) => s.linuxReady);
  const { device } = useDeviceView();
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className={cn("size-7 hover:text-foreground", devtools ? "text-foreground" : "text-muted-foreground")} aria-label="Preview settings">
              <SlidersHorizontal className="size-3.5" strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Preview settings</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-2xs font-normal text-muted-foreground">Preview size</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={device} onValueChange={(v) => setDeviceView({ device: v as Device })}>
          <DropdownMenuRadioItem value="desktop" className="text-ui">Desktop</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="tablet" className="text-ui">Tablet</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="phone" className="text-ui">Phone</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem className="text-ui" checked={devtools} onCheckedChange={(on) => (on ? void popOut("devtools") : bringBack("devtools"))}>
          DevTools
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem className="gap-2 text-ui" disabled={!linuxReady} onSelect={() => void restartPreview().catch((e) => console.warn("[preview] restart", e))}>
          <RefreshCcw className="size-3.5" /> Restart the dev server
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
