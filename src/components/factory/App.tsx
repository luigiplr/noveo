import { useEffect, useState } from "react";
import { Eye, FileCode2, Fullscreen, Loader2, Maximize2, MessageSquare, Minimize2, Monitor, Moon, RotateCw, Settings2, Sun, SquareTerminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { prefs, reload, setLane, start, useFactory, type Lane } from "@/ui/factory";
import { modelLabel, providerLabel } from "@/ui/settings";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { ChatPane } from "./ChatPane";
import { FilesPane } from "./FilesPane";
import { FxTerminalPane } from "./FxTerminalPane";
import { LinuxPane } from "./LinuxPane";
import { PreviewPane } from "./PreviewPane";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { SettingsDialog } from "./SettingsDialog";
import { useElapsed } from "./useElapsed";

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useFactory((s) => s.settings);
  const [view, setView] = useState<AgentView>(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY) as AgentView | null;
      if (saved) return saved;
    } catch {}
    return "terminal";
  });
  const [tab, setTab] = usePref<SideTab>("tab", "preview");
  const [linuxSeen, setLinuxSeen] = useState(tab === "linux");
  const [max, setMaxPref] = usePref<Side | null>("max", null);
  const [layout] = useState(() => prefs.get<Record<string, number> | null>("layout", null));
  const setMax = (f: (m: Side | null) => Side | null) => setMaxPref(f(prefs.get<Side | null>("max", null)));
  const toggleMax = (side: Side) => setMax((m) => (m === side ? null : side));

  // Cmd/Ctrl+Shift+F maximizes the pane that has focus (or restores it); Esc restores, unless a
  // terminal or the editor has focus (Esc means something there). Capture phase: xterm and
  // Monaco handle keys before they bubble.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        const side = (el?.closest("[data-pane]") as HTMLElement | null)?.dataset.pane as Side | undefined;
        setMax((m) => (m ? null : side ?? "right"));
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

  const pickView = (v: AgentView) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  return (
    <TooltipProvider delayDuration={400}>
      <div className="flex h-full flex-col">
        <TopBar onOpenSettings={() => setSettingsOpen(true)} />
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
          defaultLayout={layout ?? undefined}
          onLayoutChanged={(l) => prefs.set("layout", l)}
        >
          <ResizablePanel id="left" defaultSize="40%" minSize="26%" data-pane="left" data-pane-state={max === "right" ? "hidden" : max === "left" ? "full" : undefined} className="flex min-w-0 flex-col">
            <PaneHeader>
              <HeaderTabs
                value={view}
                onChange={pickView}
                options={[["terminal", "fx terminal", SquareTerminal], ["chat", "Chat", MessageSquare]]}
              />
              <button onClick={() => setSettingsOpen(true)} className="ml-auto h-7 truncate rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
                {modelLabel(settings.model)} · {providerLabel(settings)}
              </button>
              <MaxButton on={max === "left"} onClick={() => toggleMax("left")} />
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0" hidden={view !== "terminal"}>
                <FxTerminalPane active={view === "terminal"} />
              </div>
              <div className="absolute inset-0" hidden={view !== "chat"}>
                <ChatPane onOpenSettings={() => setSettingsOpen(true)} />
              </div>
            </div>
          </ResizablePanel>
          <ResizableHandle className={cn(max && "hidden")} />
          <ResizablePanel id="right" defaultSize="60%" minSize="30%" data-pane="right" data-pane-state={max === "left" ? "hidden" : max === "right" ? "full" : undefined} className="flex min-w-0 flex-col">
            <PaneHeader>
              <HeaderTabs
                value={tab}
                onChange={setTab}
                options={[["preview", "Preview", Eye], ["linux", "Linux", SquareTerminal], ["files", "Files", FileCode2]]}
              />
              {tab === "preview" ? <PreviewToolbar /> : <span className="flex-1" />}
              <MaxButton on={max === "right"} onClick={() => toggleMax("right")} />
            </PaneHeader>
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0" hidden={tab !== "preview"}><PreviewPane /></div>
              <div className="absolute inset-0" hidden={tab !== "linux"}>{linuxSeen && <LinuxPane active={tab === "linux"} />}</div>
              <div className="absolute inset-0" hidden={tab !== "files"}><FilesPane active={tab === "files"} /></div>
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </TooltipProvider>
  );
}

/** Both panes' headers: one height, one look. */
function PaneHeader({ children }: { children: React.ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1 border-b pr-2 pl-1">{children}</div>;
}

function MaxButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  const Icon = on ? Minimize2 : Maximize2;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" onClick={onClick} aria-label={on ? "Restore pane" : "Maximize pane"}>
          <Icon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{on ? "Restore (Esc)" : "Maximize (⌘⇧F)"}</TooltipContent>
    </Tooltip>
  );
}

/** Text tabs with a hairline under the active one, sitting on the header's bottom border. */
function HeaderTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<[T, string, LucideIcon]> }) {
  return (
    <div role="tablist" className="flex h-full items-stretch">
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
            <Icon className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
            {label}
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
        <span className="text-[13.5px] font-medium tracking-tight">v0id</span>
      </div>
      <span className="text-[13px] text-border select-none">/</span>
      <ProjectSwitcher />
      <span className="mx-1 h-4 w-px bg-border" />
      <Status />
      <div className="ml-auto flex items-center gap-0.5">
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
  const turboReady = useFactory((s) => s.turboReady);
  const bootMs = useFactory((s) => s.bootMs);
  const turboMs = useFactory((s) => s.turboMs);
  const started = useFactory((s) => s.turnStartedAt);
  const activity = useFactory((s) => s.activity);
  const elapsed = useElapsed(started);

  let dot = "bg-muted-foreground/40", label = "Starting…", detail = "";
  if (phase === "booting") { dot = "bg-warn animate-pulse"; label = "Starting Linux…"; }
  else if (phase === "error") { dot = "bg-destructive"; label = "Linux didn't start"; }
  else if (busy) { dot = "bg-agent animate-pulse"; label = "Building"; detail = `${elapsed}${activity ? ` · ${activity}` : ""}`; }
  else if (!turboReady) { dot = "bg-warn animate-pulse"; label = "Starting Next.js…"; }
  else { dot = "bg-ok"; label = "Ready"; }
  const timings = bootMs !== null ? `Linux started in ${(bootMs / 1000).toFixed(1)} s${turboMs ? ` · Next.js in ${Math.round(turboMs / 1000)} s` : ""}` : "";

  return (
    <div className="flex min-w-0 items-center gap-2 text-xs">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
      {timings && !busy ? (
        <Tooltip>
          <TooltipTrigger asChild><span className="shrink-0 cursor-default font-medium">{label}</span></TooltipTrigger>
          <TooltipContent>{timings}</TooltipContent>
        </Tooltip>
      ) : (
        <span className="shrink-0 font-medium">{label}</span>
      )}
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
      <TooltipContent>Theme: {mode === "system" ? "follows the system" : mode}</TooltipContent>
    </Tooltip>
  );
}

function PreviewToolbar() {
  const viewing = useFactory((s) => s.viewing);
  const lane = useFactory((s) => s.lane);
  const turboReady = useFactory((s) => s.turboReady);
  const linuxReady = useFactory((s) => s.linuxReady);

  return (
    <div className="flex min-w-0 flex-1 items-center justify-end">
      <div className="flex shrink-0 items-center gap-1">
        <div className="inline-flex h-7 items-center rounded-md bg-muted p-0.5">
          {(["turbo", "instant"] as Lane[]).map((l) => {
            const on = lane === l && viewing === null;
            const warming = l === "turbo" && !turboReady && linuxReady;
            return (
              <Tooltip key={l}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setLane(l)}
                    className={cn(
                      "flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors",
                      on ? "bg-background text-foreground shadow-xs dark:bg-input/40" : "text-muted-foreground hover:text-foreground",
                      warming && "cursor-progress",
                    )}
                  >
                    {warming && <Loader2 className="size-3 animate-spin" />}
                    {l === "turbo" ? "Turbopack" : "Instant"}
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">
                  {l === "turbo"
                    ? warming ? "Next.js is starting" : "next dev with Turbopack: all of Next.js"
                    : "Bundled in the page: instant, client-side only"}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" onClick={reload} aria-label="Reload preview">
              <RotateCw className="size-3.5" />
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
              onClick={() => void document.getElementById("preview-pane")?.requestFullscreen?.()}
              aria-label="Full screen preview"
            >
              <Fullscreen className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Full screen</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
