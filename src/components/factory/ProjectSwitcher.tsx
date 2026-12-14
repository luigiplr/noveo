import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, LayoutGrid, LogIn, NotebookPen, Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { openProject, refreshProjects, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ProjectExportMenu, ProjectSourcesDialogs } from "./ProjectSources";
import { AllProjects, openAllProjects } from "./AllProjects";
import { NO_AUTOFILL } from "@/components/ui/input";
import { ProjectInstructionsDialog } from "./ProjectInstructions";
import { useCollab } from "@/collab/session";
import { openJoin, openLeave } from "./collab/JoinDialog";
import { WordPressDialogs } from "./wp/WordPressDialogs";
import { ProjectMark } from "./wp/ProjectMark";
import { openWpDialog } from "@/wp/dialogs";
import { Spinner } from "@/components/ui/spinner";
import { askToMove } from "@/ui/projectMove";
import { MoveProjectDialogs } from "./MoveProjectDialog";

/** When it was last edited, as briefly as a menu row allows: "now", "5 min", "7 h", "3 d". */
function short(ms: number) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** The open project, and the others on the guest's disk: open, new, rename, delete. */
export function ProjectSwitcher() {
  const projects = useFactory((s) => s.projects);
  const projectId = useFactory((s) => s.projectId);
  const busy = useFactory((s) => s.busy);
  // The list can show from last time before Linux is up (src/ui/factory.ts start); switching waits for it.
  const ready = useFactory((s) => s.linuxReady);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [instructions, setInstructions] = useState(false);
  const current = projects.find((p) => p.id === projectId);
  // The five most recently edited, the open one among them always.
  const recent = [...projects].sort((a, b) => (b.id === projectId ? 1 : 0) - (a.id === projectId ? 1 : 0) || b.updatedAt - a.updatedAt).slice(0, 5);
  const guest = useCollab((s) => s.role === "guest" && s.phase === "live");
  const sharedOwner = useCollab((s) => s.owner?.name ?? "");
  const sharedName = useCollab((s) => s.project ?? "");

  useEffect(() => {
    if (!open) return;
    // Which projects other tabs have open changes without a word to this one: look again on open.
    void refreshProjects();
  }, [open]);

  if (!projects.length) return <><ProjectSourcesDialogs /><WordPressDialogs /><AllProjects /><MoveProjectDialogs /></>;
  // In someone's session: their project, which only they can rename or delete.
  if (guest) return <SharedProject owner={sharedOwner} name={sharedName} />;

  const run = async (label: string, fn: () => Promise<void>) => {
    setWorking(label);
    try { await fn(); } catch (e) { console.error("[factory] project", e); } finally { setWorking(null); }
  };

  return (
    <>
    <ProjectSourcesDialogs />
    <WordPressDialogs />
    <AllProjects />
    <MoveProjectDialogs />
    <ProjectInstructionsDialog open={instructions} onOpenChange={setInstructions} name={current?.name} />
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button className="flex h-7 max-w-56 items-center gap-1.5 rounded-md px-2 text-ui text-foreground hover:bg-accent data-[state=open]:bg-accent">
          {working ? <Spinner className="text-muted-foreground" /> : current?.kind && current.kind !== "next" ? <ProjectMark kind={current.kind} className="text-foreground/80" /> : null}
          <span className="truncate">{current?.name ?? "Project"}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-1">
        {busy ? <p className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">The agent is working. You can switch when it's done.</p>
          : !ready && <p className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">Linux is starting. You can switch in a moment.</p>}
        <div className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">Recent</div>
        {recent.map((p) => (
          <DropdownMenuItem
            key={p.id}
            // Open in another tab: browsers won't switch to it, so the project can move here instead.
            // The dialog opens once the menu has closed, or the focus the menu hands back would close it.
            onSelect={() => { if (p.id === projectId || busy || !ready) return; if (p.elsewhere) setTimeout(() => askToMove(p)); else void run("open", () => openProject(p.id)); }}
            disabled={(busy || !ready) && p.id !== projectId}
            className="gap-2 text-ui"
          >
            <ProjectMark kind={p.kind} className={cn("size-3.5", p.id === projectId ? "text-foreground" : "text-muted-foreground")} />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.id === projectId ? <Check className="size-3.5 shrink-0" /> : <span className="shrink-0 text-2xs text-muted-foreground">{p.elsewhere ? "other tab" : short(p.updatedAt)}</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => openAllProjects()} className="gap-2 text-ui">
          <LayoutGrid className="size-3.5 text-muted-foreground" />
          <span className="flex-1">All projects</span>
          <DropdownMenuShortcut>⌘O</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={busy} onSelect={() => openWpDialog({ kind: "new" })} className="gap-2 text-ui">
          <Plus className="size-3.5 text-muted-foreground" /> New project…
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onSelect={() => openJoin()} className="gap-2 text-ui">
          <LogIn className="size-3.5 text-muted-foreground" /> Join a session
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">This project</div>
        <DropdownMenuItem onSelect={() => setInstructions(true)} className="gap-2 text-ui">
          <NotebookPen className="size-3.5 text-muted-foreground" /> Instructions
        </DropdownMenuItem>
        <ProjectExportMenu run={run} />
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

/** The project menu while in someone's session: their project, shared, and the way out. */
function SharedProject({ owner, name }: { owner: string; name: string }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button className="flex h-7 max-w-64 items-center gap-1.5 rounded-md px-2 text-ui text-foreground hover:bg-accent data-[state=open]:bg-accent">
          <span className="truncate">{name}</span>
          <span className="shrink-0 text-muted-foreground">· shared</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 p-1">
        <div className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">{owner}'s project · shared</div>
        <DropdownMenuItem className="items-start gap-2 py-1.5" onSelect={(e) => e.preventDefault()}>
          <Check className="mt-0.5 size-3.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-ui">{name}</div>
            <div className="text-2xs text-muted-foreground">Only {owner} can rename or delete it</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openLeave()} className="gap-2 text-ui">Leave</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NameInput({ initial, placeholder, onDone: done }: { initial: string; placeholder?: string; onDone: (name: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  // Enter, Escape and the blur that follows them (the menu closes) finish once only.
  const finished = useRef(false);
  const onDone = (name: string) => {
    if (finished.current) return;
    finished.current = true;
    done(name);
  };
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <div className="px-1 py-1">
      <input
        {...NO_AUTOFILL}
        ref={ref}
        defaultValue={initial}
        placeholder={placeholder}
        spellCheck={false}
        onKeyDown={(e) => {
          e.stopPropagation(); // the menu's typeahead would take the keys
          if (e.key === "Enter") onDone(e.currentTarget.value.trim());
          if (e.key === "Escape") onDone("");
        }}
        onBlur={(e) => onDone(e.currentTarget.value.trim() === initial ? "" : e.currentTarget.value.trim())}
        className="h-7 w-full rounded-md border bg-background px-2 text-ui outline-none focus:border-ring"
      />
    </div>
  );
}
