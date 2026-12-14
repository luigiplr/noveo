import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, LogIn, NotebookPen, Pencil, Plus, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { deleteProject, openProject, refreshProjects, renameProject, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ProjectSourcesDialogs, ProjectSourcesItems } from "./ProjectSources";
import { NO_AUTOFILL } from "@/components/ui/input";
import { ProjectInstructionsDialog } from "./ProjectInstructions";
import { useCollab } from "@/collab/session";
import { openJoin, openLeave } from "./collab/JoinDialog";
import { WordPressDialogs } from "./wp/WordPressDialogs";
import { ProjectMark } from "./wp/ProjectMark";
import { openWpDialog } from "@/wp/dialogs";
import { Spinner } from "@/components/ui/spinner";

function ago(ms: number) {
  if (!ms) return "not edited yet";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "edited just now";
  if (s < 3600) return `edited ${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `edited ${Math.floor(s / 3600)} h ago`;
  return `edited ${Math.floor(s / 86400)} d ago`;
}

/** The open project, and the others on the guest's disk: open, new, rename, delete. */
export function ProjectSwitcher() {
  const projects = useFactory((s) => s.projects);
  const projectId = useFactory((s) => s.projectId);
  const busy = useFactory((s) => s.busy);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // a project id, or "new"
  const [confirm, setConfirm] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [instructions, setInstructions] = useState(false);
  const current = projects.find((p) => p.id === projectId);
  const guest = useCollab((s) => s.role === "guest" && s.phase === "live");
  const sharedOwner = useCollab((s) => s.owner?.name ?? "");
  const sharedName = useCollab((s) => s.project ?? "");

  useEffect(() => {
    if (!open) { setEditing(null); setConfirm(null); return; }
    // Which projects other tabs have open changes without a word to this one: look again on open.
    void refreshProjects();
  }, [open]);

  if (!projects.length) return <><ProjectSourcesDialogs /><WordPressDialogs /></>;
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
        <div className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">Projects</div>
        <div className="max-h-72 overflow-y-auto">
          {projects.map((p) =>
            editing === p.id ? (
              <NameInput
                key={p.id}
                initial={p.name}
                onDone={(name) => { setEditing(null); if (name && name !== p.name) void run("rename", () => renameProject(p.id, name)); }}
              />
            ) : (
              <DropdownMenuItem
                key={p.id}
                onSelect={(e) => {
                  if (confirm === p.id) { e.preventDefault(); return; }
                  if (p.id !== projectId && !busy && !p.elsewhere) void run("open", () => openProject(p.id));
                }}
                disabled={(busy && p.id !== projectId) || p.elsewhere}
                className="group items-start gap-2 py-1.5"
              >
                <Check className={cn("mt-0.5 size-3.5 shrink-0", p.id === projectId ? "opacity-100" : "opacity-0")} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-ui">{p.kind && p.kind !== "next" && <ProjectMark kind={p.kind} className="size-3 text-muted-foreground" />}<span className="truncate">{p.name}</span></div>
                  <div className="text-2xs text-muted-foreground">{p.elsewhere ? "Open in another tab" : p.wp?.site ? `Linked to ${new URL(p.wp.site).hostname}` : ago(p.updatedAt)}</div>
                </div>
                {confirm === p.id ? (
                  <span className="flex shrink-0 items-center gap-1 self-center">
                    <button
                      className="rounded px-1.5 py-0.5 text-2xs text-destructive hover:bg-destructive/10"
                      onClick={(e) => { e.stopPropagation(); setConfirm(null); void run("delete", () => deleteProject(p.id)); }}
                    >
                      Delete
                    </button>
                    <button className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-accent" onClick={(e) => { e.stopPropagation(); setConfirm(null); }}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-0.5 self-center opacity-0 group-hover:opacity-100 group-focus:opacity-100">
                    <button
                      aria-label={`Rename ${p.name}`}
                      className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setEditing(p.id); }}
                    >
                      <Pencil className="size-3" />
                    </button>
                    {p.id !== projectId && !p.elsewhere && (
                      <button
                        aria-label={`Delete ${p.name}`}
                        className="rounded p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConfirm(p.id); }}
                      >
                        <Trash2 className="size-3" />
                      </button>
                    )}
                  </span>
                )}
              </DropdownMenuItem>
            ),
          )}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setInstructions(true)} className="gap-2 text-ui">
          <NotebookPen className="size-3.5" /> Project instructions
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onSelect={() => openWpDialog({ kind: "new" })} className="gap-2 text-ui">
          <Plus className="size-3.5" /> New project…
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onSelect={() => openJoin()} className="gap-2 text-ui">
          <LogIn className="size-3.5" /> Join a session
        </DropdownMenuItem>
        <ProjectSourcesItems run={run} close={() => setOpen(false)} />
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
