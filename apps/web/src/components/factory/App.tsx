import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatSkeleton, TerminalSkeleton } from "./LoadingSkeleton";
import { onShowChat, showChat } from "@/ui/agentView";
import { HeaderTabs, PaneHeader } from "./PaneHeader";
import { Mark } from "./Mark";
import { FeedbackButton } from "./FeedbackButton";
import { UsageConsent } from "./UsageConsent";
import { Wordmark } from "./Wordmark";
import CodeXml from "lucide-react/icons/code-xml";
import Eye from "lucide-react/icons/eye";
import Maximize2 from "lucide-react/icons/maximize-2";
import MessageSquare from "lucide-react/icons/message-square";
import Minimize2 from "lucide-react/icons/minimize-2";
import RefreshCcw from "lucide-react/icons/refresh-ccw";
import Settings2 from "lucide-react/icons/settings-2";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import SquareTerminal from "lucide-react/icons/square-terminal";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import type { GroupImperativeHandle } from "react-resizable-panels";
import { onLayoutRequest, RIGHT_PERCENT, sizeOf } from "@/ui/layoutControl";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { openRoute, prefs, reload, restartPreview, start, useFactory } from "@/ui/factory";
import "@/ui/devFreeze"; // rests the dev server while the tab is hidden
import { cn } from "@/ui/utils";
import { ProjectPreview, ProjectToolbar } from "./wp/ProjectPreview";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { AllProjectsSlot } from "./AllProjectsSlot";
import { DeployButton } from "./deploy/DeployButton";
import { AccountMenu } from "./account/AccountMenu";
import type { SettingsPage } from "./SettingsDialog";
import { Notifications } from "./Notifications";
import { OutsideAgentBar } from "./OutsideAgentBar";
import { Invite, Welcome } from "./Welcome";
import { PopoutSlot, PoppedStrip, ReopenHint } from "./PopoutPane";
import { AddressField, FullscreenButton, WindowMenu } from "./PreviewBar";
import { LiveButton } from "./LiveButton";
import { StartingStatus, useBootStepLabel } from "./BootStage";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DevtoolsWindow } from "./DevtoolsPane";
import { PickButton } from "./PickButton";
import { CommentsButton } from "./comments/CommentsToolbar";
import { DeviceToggle } from "./DeviceToggle";
import { bringBack, isPopped, popOut, usePopouts, type PaneId } from "@/ui/popout";
import { NetworkRelayDialog } from "./NetworkRelayDialog";
import { RareDialogs } from "./RareDialogs";
import { HistoryButton, HistoryPanel, ViewingBanner } from "./HistoryPanel";
import { setHistoryOpen } from "@/ui/checkpoints";
import { OPEN_SETTINGS_EVENT } from "@/backend/command";
import { ShareButton } from "./collab/People";
import { FollowButton } from "./collab/Pointers";
import { StatusDot } from "@/components/ui/status-dot";
import { PluginPaneSlots, PluginDialogs, PluginsButton, paneTabs, usePluginPanes } from "./plugins/AppParts";
import { useCliHarness } from "./harness/useCliHarness";
import { CLIS_LIVE, harnessName } from "@/harness/catalog";
import { HarnessMark } from "./harness/HarnessMark";
import { HarnessActions } from "./harness/HarnessActions";
import { HarnessPicker } from "./harness/HarnessMenu";
import { LinuxTakeover, useTakeover } from "./harness/LinuxTakeover";

// The heavy panes load when first shown, not with the page: Chat (assistant-ui, markdown) and
// the terminals (xterm.js, libfx's terminal). Each is fetched when the page is idle too.
const loadChat = () => import("./ChatPane");
const loadLinux = () => import("./LinuxPane");
const loadFiles = () => import("./FilesPane");
const loadFx = () => import("./FxTerminalPane");
const ChatPane = lazy(() => loadChat().then((m) => ({ default: m.ChatPane })));
const FxTerminalPane = lazy(() => loadFx().then((m) => ({ default: m.FxTerminalPane })));
const LinuxPane = lazy(() => loadLinux().then((m) => ({ default: m.LinuxPane })));
const FilesPane = lazy(() => loadFiles().then((m) => ({ default: m.FilesPane })));
// A CLI harness (Claude Code, Codex, OpenCode, pi) in the left pane, when one is chosen.
const HarnessPane = lazy(() => import("./harness/HarnessPane").then((m) => ({ default: m.HarnessPane })));
// Settings (its pages, sign-ins and forms) loads the first time it opens, fetched at idle too.
const loadSettings = () => import("./SettingsDialog");
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })));

type AgentView = "terminal" | "chat" | "harness";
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
/** Below the phone's top bar (52 px) and view tabs (44 px). */
const MOBILE_TOAST_TOP = "calc(env(safe-area-inset-top) + 104px)";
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

// The panes coming in as Linux's start screen fades (LinuxTakeover: a 300 ms fade).
const PANE_IN = "animate-in fade-in duration-500 ease-out fill-mode-backwards motion-reduce:animate-none";
/** True for a moment after `covered` goes off: long enough for the panes' entrance to play once. */
function useEntering(covered: boolean): boolean {
  const [was, setWas] = useState(covered);
  const [entering, setEntering] = useState(false);
  if (was !== covered) {
    setWas(covered);
    setEntering(!covered);
  }
  useEffect(() => {
    if (!entering) return;
    const t = setTimeout(() => setEntering(false), 800);
    return () => clearTimeout(t);
  }, [entering]);
  return entering;
}

export function App() {
  const appUp = useAppUp();
  // While Linux boots (again, after a restart or a project switch) only the preview's boot scene shows.
  const booting = !useFactory((s) => s.linuxReady);
  const mobile = useMobile();
  const [mtab, setMtab] = usePref<MobileTab>("mtab", "chat");
  usePageTitle();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSeen, setSettingsSeen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | undefined>();
  const [view, setView] = useState<AgentView>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY) as AgentView | null;
      if (saved) return saved;
    } catch {}
    return "chat";
  });
  const [tab, setTab] = usePref<SideTab>("tab", "preview");
  // Until the app has shown once the header's tabs are hidden, so nothing can be switched: the
  // right pane shows the preview and its boot scene then, whatever tab was last used.
  const shown: SideTab = appUp && !booting ? tab : "preview";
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
  }, [setTab, setMtab]);
  const [linuxSeen, setLinuxSeen] = useState(tab === "linux");
  const [filesSeen, setFilesSeen] = useState(tab === "files");
  const [chatSeen, setChatSeen] = useState(view === "chat");
  const [terminalSeen, setTerminalSeen] = useState(view === "terminal");
  const [harnessSeen, setHarnessSeen] = useState(view === "harness");
  const [max, setMaxPref] = usePref<Side | null>("max", null);
  const [layout] = useState(() => prefs.get<Record<string, number> | null>("layout", null));
  const setMax = (f: (m: Side | null) => Side | null) => setMaxPref(f(prefs.get<Side | null>("max", null)));
  const toggleMax = (side: Side) => setMax((m) => (m === side ? null : side));

  // The right pane's tabs can pop out into their own windows (src/ui/popout.ts): a popped
  // tab gives way to the next one, the left pane takes the space once all three are out, and
  // a tab that comes back shows.
  const pops = usePopouts();
  const panes = usePluginPanes();
  // A package's pane that went away (turned off, removed) gives its place back to the preview.
  useEffect(() => { if (panes && tab.startsWith("ext:") && !panes.some((p) => p.key === tab)) setTab("preview"); });
  const RIGHT: SideTab[] = ["preview", "linux", "files"];
  const rightOut = RIGHT.every((t) => pops.has(t));
  const tabNow = useRef(tab);
  useLayoutEffect(() => { tabNow.current = tab; });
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
  });

  // Cmd/Ctrl+Shift+F maximizes the pane that has focus (or restores it); Esc restores, unless a
  // terminal or the editor has focus (Esc means something there). Capture phase: xterm and
  // Monaco handle keys before they bubble.
  const popTabRef = useRef(popTab);
  useLayoutEffect(() => { popTabRef.current = popTab; });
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
  if (!settingsSeen && settingsOpen) setSettingsSeen(true);
  if (!linuxSeen && (tab === "linux" || pops.has("linux") || (mobile && mtab === "linux"))) setLinuxSeen(true);
  if (!filesSeen && (tab === "files" || pops.has("files") || (mobile && mtab === "files"))) setFilesSeen(true);
  if (!chatSeen && (view === "chat" || view === "harness" || (mobile && mtab === "chat"))) setChatSeen(true);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 3000));
    idle(() => { void loadChat(); void loadLinux(); void loadFiles(); void loadFx(); void loadSettings(); }, { timeout: 15_000 });
  }, []);

  const pickView = (v: AgentView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };
  // A CLI harness takes fx's native-terminal tab; Chat drives the same harness headlessly.
  // On a phone the Chat tab switches between those two interfaces too.
  const cli = useCliHarness(useCallback(() => {
    setView("harness");
    setMtab("chat");
    try { localStorage.setItem(VIEW_KEY, "harness"); } catch {}
  }, [setMtab]));
  // Nothing in either pane can run before Linux (and a WordPress site's PHP), so their start takes
  // the whole width (both panes hidden under it), and the panes come in as it fades.
  const { on: takeover, state: takeoverState } = useTakeover(!!cli);
  // An agent arranging the workspace (set_layout, src/ui/layoutControl.ts).
  const group = useRef<GroupImperativeHandle | null>(null);
  useEffect(() => onLayoutRequest(async (r) => {
    const TABS = { preview: "preview", terminal: "linux", editor: "files" } as const;
    if (r.tab) { setTab(TABS[r.tab]); if (mobile) setMtab(TABS[r.tab]); }
    if (r.left) { pickView(r.left === "chat" ? "chat" : cli ? "harness" : "terminal"); if (mobile) setMtab("chat"); }
    let m = max;
    if (r.right) {
      m = r.right === "full" ? "right" : r.right === "hidden" ? "left" : null;
      setMax(() => m);
      if (m === null && r.right !== "full" && r.right !== "hidden") {
        // Once a pane back from hiding has been measured again: the group settles its layout
        // then, and a split set before that is lost.
        if (max !== null) await new Promise((f) => setTimeout(f, 200));
        const p = RIGHT_PERCENT[r.right];
        group.current?.setLayout({ left: 100 - p, right: p });
      }
    }
    const right = Math.round(group.current?.getLayout().right ?? 60);
    const tabNowName = (r.tab ?? (tab === "linux" ? "terminal" : tab === "files" ? "editor" : tab));
    return { right: sizeOf(m, right), rightPercent: right, tab: tabNowName, left: r.left ?? (view === "chat" ? "chat" : "terminal"), phone: mobile };
  }));
  const entering = useEntering(takeover);
  const agentView: AgentView = cli ? (view === "terminal" ? "harness" : view) : (view === "harness" ? "terminal" : view);
  if (!terminalSeen && agentView === "terminal") setTerminalSeen(true);
  const nativeCli = cli && view === "harness";
  if (!harnessSeen && nativeCli) setHarnessSeen(true);
  // fx asks in the chat's question card (src/ui/fxCommands.ts): its toast's button shows the chat.
  useEffect(() => onShowChat(() => {
    setView("chat");
    try { localStorage.setItem(VIEW_KEY, "chat"); } catch {}
  }), []);

  const openSettings = () => setSettingsOpen(true);
  const dialogs = (
    <>
      <ReopenHint />
      <AllProjectsSlot />
      <DevtoolsWindow />
      <Suspense fallback={null}>{settingsSeen && <SettingsDialog open={settingsOpen} onOpenChange={(o) => { setSettingsOpen(o); if (!o) setSettingsPage(undefined); }} page={settingsPage} />}</Suspense>
      <NetworkRelayDialog onOpenSettings={() => { setSettingsPage("network"); setSettingsOpen(true); }} />
      <RareDialogs />
      {/* One stack for every toast: the preview's empty bottom-right corner, or under the tabs on a phone. */}
      <Toaster {...(mobile && { position: "top-center", offset: { top: MOBILE_TOAST_TOP }, mobileOffset: { top: MOBILE_TOAST_TOP } })} />
      <Notifications />
      <OutsideAgentBar />
      <Welcome onOpenSettings={(page) => { setSettingsPage(page); setSettingsOpen(true); }} />
      <UsageConsent />
      <Invite />
      <PluginDialogs />
    </>
  );

  if (mobile) {
    return (
      <TooltipProvider delayDuration={400}>
        <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
          <MobileTopBar onOpenSettings={openSettings} />
          <MobileTabs value={mtab} onChange={setMtab} appUp={appUp && !booting} chatLabel={cli ? harnessName(cli) : undefined} />
          {mtab === "preview" && <div className="@container flex h-11 shrink-0 items-center border-b px-2"><ProjectToolbar next={<PreviewToolbar />} /></div>}
          {mtab === "chat" && (
            <div className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
              {CLIS_LIVE && <HarnessPicker place="row" onOpenSettings={openSettings} />}
              <span className="flex-1" />
              {cli && <HarnessActions id={cli} />}
              {nativeCli && <Button size="sm" variant="ghost" onClick={showChat}>Chat</Button>}
            </div>
          )}
          {mtab !== "chat" && <ViewingBanner />}
          <div className="relative min-h-0 flex-1">
            <div className="absolute inset-0" hidden={mtab !== "chat" || !!nativeCli}>
              <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={openSettings} />}</Suspense>
            </div>
            {cli && <div className="absolute inset-0" hidden={mtab !== "chat" || !nativeCli}>
              <Suspense fallback={<TerminalSkeleton />}>{harnessSeen && <HarnessPane active={mtab === "chat" && !!nativeCli} onOpenSettings={openSettings} />}</Suspense>
            </div>}
            <div className="absolute inset-0" hidden={mtab !== "preview"}><ProjectPreview /></div>
            <div className="absolute inset-0" hidden={mtab !== "linux"}><Suspense fallback={null}>{linuxSeen && <LinuxPane active={mtab === "linux"} />}</Suspense></div>
            <div className="absolute inset-0" hidden={mtab !== "files"}><Suspense fallback={null}>{filesSeen && <FilesPane active={mtab === "files"} />}</Suspense></div>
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
        <div className="relative flex min-h-0 flex-1">
        <LinuxTakeover on={takeover} state={takeoverState} />
        <ResizablePanelGroup
          orientation="horizontal"
          className={cn("isolate min-h-0 flex-1", takeover && "hidden!")}
          defaultLayout={layout ?? undefined}
          groupRef={group}
          onLayoutChanged={(l) => prefs.set("layout", l)}
        >
          <ResizablePanel id="left" defaultSize="40%" minSize="26%" data-pane="left" data-pane-state={max === "right" && !rightOut ? "hidden" : max === "left" || rightOut ? "full" : undefined} className={cn("flex min-w-0 flex-col", entering && PANE_IN)}>
            <PaneHeader>
              <HeaderTabs
                value={agentView}
                onChange={pickView}
                options={[
                  cli ? ["harness", harnessName(cli), null, <HarnessMark key="m" id={cli} size="sm" on className="bg-transparent" />] : ["terminal", "fx", null],
                  ["chat", "Chat", MessageSquare],
                ]}
                // The first tab is the harness (fx, or the CLI in its place): its chevron swaps it.
                trailing={CLIS_LIVE ? { [cli ? "harness" : "terminal"]: <HarnessPicker onOpenSettings={() => setSettingsOpen(true)} /> } : undefined}
              />
              <span className="flex-1" />
              {cli && agentView === "harness" && <HarnessActions id={cli} />}
              <HistoryButton />
              <MaxButton on={max === "left"} onClick={() => toggleMax("left")} />
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0" hidden={agentView !== "terminal"}>
                <Suspense fallback={<TerminalSkeleton />}>{terminalSeen && <FxTerminalPane active={agentView === "terminal"} onOpenSettings={() => setSettingsOpen(true)} />}</Suspense>
              </div>
              {cli && <div className="absolute inset-0" hidden={agentView !== "harness"}>
                <Suspense fallback={<TerminalSkeleton />}>{harnessSeen && <HarnessPane active={agentView === "harness"} onOpenSettings={() => setSettingsOpen(true)} />}</Suspense>
              </div>}
              <div className="absolute inset-0" hidden={agentView !== "chat"}>
                <Suspense fallback={<ChatSkeleton />}>{chatSeen && <ChatPane onOpenSettings={() => setSettingsOpen(true)} />}</Suspense>
              </div>
              <HistoryPanel onView={() => setTab("preview")} />
            </div>
          </ResizablePanel>
          <ResizableHandle className={cn((max || rightOut) && "hidden")} />
          <ResizablePanel id="right" defaultSize="60%" minSize="30%" data-pane="right" data-pane-state={max === "left" || rightOut ? "hidden" : max === "right" ? "full" : undefined} className={cn("flex min-w-0 flex-col", entering && PANE_IN, entering && "delay-100")}>
            <PaneHeader>
              {/* Nothing to switch between until Linux is up and the app has shown once: the
                  header keeps its height (no jump) and its controls fade in then. */}
              <div className={cn("@container flex min-w-0 flex-1 items-center transition-opacity duration-300", !appUp && "pointer-events-none opacity-0")} aria-hidden={!appUp}>
                <HeaderTabs
                  value={shown}
                  onChange={setTab}
                  disabled={(v) => booting && v !== "preview"}
                  options={[["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml], ...paneTabs(panes)]}
                  popped={pops.has}
                  compact
                />
                {shown === "preview" ? <ProjectToolbar next={<PreviewToolbar />} /> : <span className="flex-1" />}
                <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
                <WindowMenu maxed={max === "right"} onMax={() => toggleMax("right")} canPop={!pops.has(tab) && !booting} onPop={popTab} preview={shown === "preview"} />
              </div>
            </PaneHeader>
            <ViewingBanner />
            <div className="relative min-h-0 flex-1">
              <PopoutSlot id="preview" className="absolute inset-0" hidden={shown !== "preview"} chrome={<><ProjectToolbar next={<PreviewToolbar />} /><FullscreenButton /></>}><ProjectPreview /></PopoutSlot>
              <PopoutSlot id="linux" className="absolute inset-0" hidden={shown !== "linux"}><Suspense fallback={null}>{linuxSeen && <LinuxPane active={shown === "linux" || pops.has("linux")} />}</Suspense></PopoutSlot>
              <PopoutSlot id="files" className="absolute inset-0" hidden={shown !== "files"}><Suspense fallback={null}>{filesSeen && <FilesPane active={shown === "files" || pops.has("files")} />}</Suspense></PopoutSlot>
              <PluginPaneSlots panes={panes} tab={shown} popped={pops.has} />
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
      <div className="[&>div]:h-8 [&>div]:rounded-full [&_button]:h-8"><DeployButton /></div>
      <HistoryButton className="size-11 [&_svg]:size-[18px]" />
      <Button variant="ghost" size="icon" className="size-11 text-muted-foreground hover:text-foreground" onClick={onOpenSettings} aria-label="Settings">
        <Settings2 className="size-[18px]" />
      </Button>
    </header>
  );
}

/** The four views, one at a time: labelled tabs with a line under the open one. A dot on Chat while the agent works elsewhere. */
function MobileTabs({ value, onChange, appUp, chatLabel }: { value: MobileTab; onChange: (v: MobileTab) => void; appUp: boolean; chatLabel?: string }) {
  const busy = useFactory((s) => s.busy);
  // A CLI harness takes the Chat tab's place on a phone (its terminal is the chat).
  const tabs: Array<[MobileTab, string, LucideIcon]> = [["chat", chatLabel ?? "Chat", chatLabel ? SquareTerminal : MessageSquare], ["preview", "Preview", Eye], ["linux", "Terminal", SquareTerminal], ["files", "Editor", CodeXml]];
  return (
    <div role="tablist" aria-label="Views" className="grid shrink-0 grid-cols-4 border-b px-1.5">
      {tabs.map(([v, label, Icon]) => {
        const on = value === v;
        const waiting = v !== "chat" && !appUp;
        return (
          <button type="button"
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
        <FeedbackButton />
        <ShareButton />
        <PluginsButton />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground hover:text-foreground" onClick={onOpenSettings} aria-label="Settings">
              <Settings2 className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
        <span aria-hidden className="mx-1.5 h-4.5 w-px bg-border" />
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

/** The tab's title follows the open project: "My app · noveo.dev". */
function usePageTitle() {
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name);
  useEffect(() => { document.title = name ? `${name} · noveo.dev` : "noveo.dev"; }, [name]);
}

/** True once Linux is up and the preview has loaded once; it stays true after that. */
function useAppUp() {
  // A WordPress project's preview is the WordPress host's (src/wp/), up once Linux is.
  const now = useFactory((s) => s.linuxReady && (s.frame.loaded || s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress"));
  const [seen, setSeen] = useState(false);
  if (now && !seen) setSeen(true);
  return seen || !!now;
}

/**
 * A Next.js (or other framework) project's page controls: its address with rebuild at the end,
 * then the tools used while working on it: the preview's size, picking an element, comments, and
 * a menu with DevTools and restarting the dev server.
 */
function PreviewToolbar() {
  const viewing = useFactory((s) => s.viewing);
  const turboReady = useFactory((s) => s.turboReady);
  const linuxReady = useFactory((s) => s.linuxReady);
  const path = useFactory((s) => s.framePath);
  const startedAt = useFactory((s) => (s.turboReady ? null : s.turboStartedAt));
  // Starting: Linux booting (timed from the page's load), then the app's server.
  const starting = !linuxReady || (!turboReady && startedAt !== null && viewing === null);
  const step = useBootStepLabel();

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 pl-2">
      <AddressField
        id="preview-path"
        value={path}
        onGo={openRoute}
        onReload={reload}
        reloadLabel="Rebuild the preview"
        disabled={!linuxReady}
        status={starting && <StartingStatus since={linuxReady ? startedAt : performance.timeOrigin} detail={step} />}
      />
      <div className="flex shrink-0 items-center gap-1">
        <FollowButton />
        <DeviceToggle />
        <PickButton />
        <CommentsButton />
        <LiveButton />
        <PreviewMenu />
      </div>
    </div>
  );
}

/** The preview's less used tools: DevTools and restarting the dev server. */
function PreviewMenu() {
  const devtools = usePopouts().has("devtools");
  const linuxReady = useFactory((s) => s.linuxReady);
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
