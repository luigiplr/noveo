// All projects (⌘O, the project menu, /projects): every project on this disk, as cards with their
// latest preview or as a list, in folders. Search (across every folder), a filter by stack (shown
// once there is more than one), a sort, and per project: open, settings, rename, move to a folder, delete.
// Settings stays inside this dialog (ProjectSettings.tsx): overview, instructions, memories and Linux.
// Select (or a checkbox) picks several to move or delete at once: shift-click for a range, ⌘A for
// all shown, Esc to stop. A project can also be dragged onto a folder. The view and the sort are
// kept in this browser. The items are ProjectTiles.tsx; the folders, src/ui/projectFolders.ts.
import { useEffect, useMemo, useState } from "react";
import { useStartOver } from "@/ui/factory/startOver";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, Folder, FolderPlus, LayoutGrid, List, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { kindOf } from "@/kinds";
import { openProject, useFactory } from "@/ui/factory";
import { useCollab } from "@/collab/session";
import { createFolder, moveToFolder, useFolders } from "@/ui/projectFolders";
import { cn } from "@/ui/utils";
import { openWpDialog } from "@/wp/dialogs";
import { askToMove } from "@/ui/projectMove";
import { NameInput } from "./NameInput";
import { ProjectMark } from "./wp/ProjectMark";
import { registerSlashCommand } from "./chat/commands";
import { DeleteProjectsDialog } from "./DeleteProjectsDialog";
import { ProjectSettings } from "./ProjectSettings";
import { FolderCard, FolderRow, kindId, LIST_COLS, NewProjectRow, ProjectCard, ProjectRow, useDropTarget, type ProjectMeta } from "./ProjectTiles";

const OPEN = "noveo:all-projects";
/** Opens All projects, optionally straight to one project's settings. */
export const openAllProjects = (projectId?: string, tab = "overview") => window.dispatchEvent(new CustomEvent(OPEN, { detail: projectId ? { id: projectId, tab } : undefined }));

registerSlashCommand({ id: "projects", description: "All your projects", icon: Search, run: () => { openAllProjects(); } });

type View = "grid" | "list";
type Sort = "edited" | "created" | "name" | "stack";
const SORTS: Record<Sort, { label: string; cmp: (a: ProjectMeta, b: ProjectMeta) => number }> = {
  edited: { label: "Last edited", cmp: (a, b) => b.updatedAt - a.updatedAt },
  created: { label: "Newest first", cmp: (a, b) => b.createdAt - a.createdAt },
  name: { label: "Name", cmp: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) },
  stack: { label: "Stack", cmp: (a, b) => kindOf(kindId(a)).label.localeCompare(kindOf(kindId(b)).label) || b.updatedAt - a.updatedAt },
};
const PREFS = "noveo.projects.view";
function readPrefs(): { view: View; sort: Sort } {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS) ?? "null") as { view?: View; sort?: Sort } | null;
    return { view: v?.view === "list" ? "list" : "grid", sort: v?.sort && v.sort in SORTS ? v.sort : "edited" };
  } catch { return { view: "grid", sort: "edited" }; }
}

export function AllProjects() {
  const [open, setOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState("overview");
  const [query, setQuery] = useState("");
  const [stack, setStack] = useState("all");
  const [{ view, sort }, setPrefs] = useState(readPrefs);
  const prefer = (next: Partial<{ view: View; sort: Sort }>) => setPrefs((was) => {
    const v = { ...was, ...next };
    try { localStorage.setItem(PREFS, JSON.stringify(v)); } catch {}
    return v;
  });
  /** The folder being looked at; null: the top level. */
  const [folder, setFolder] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const projects = useFactory((s) => s.projects);
  const guest = useCollab((s) => s.role === "guest" && s.phase === "live");
  const projectId = useFactory((s) => s.projectId);
  const busy = useFactory((s) => s.busy);
  const folders = useFolders();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  // The last project went: Start a project takes over, and this steps aside.
  const startOver = useStartOver() !== null;

  useEffect(() => {
    const show = (event: Event) => {
      if (guest) return;
      const d = (event as CustomEvent<{ id: string; tab: string } | undefined>).detail;
      setDetailId(d?.id ?? null); setDetailTab(d?.tab ?? "overview"); setOpen(true);
    };
    // ⌘O / Ctrl+O, anywhere in the app (the browser's own Open file is no use here).
    const onKey = (e: KeyboardEvent) => {
      if (!guest && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(OPEN, show); window.removeEventListener("keydown", onKey); };
  }, [guest]);

  const sorted = useMemo(() => [...projects].sort(SORTS[sort].cmp), [projects, sort]);
  // The stacks on this disk, by how many projects use each.
  const stacks = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of projects) n.set(kindId(p), (n.get(kindId(p)) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }, [projects]);
  const q = query.trim().toLowerCase();
  // A folder that was deleted (here or in another tab) while open: back to the top level.
  const inFolder = folder && folders.includes(folder) ? folder : null;
  const ofStack = (p: ProjectMeta) => stack === "all" || kindId(p) === stack;
  // Searching looks in every folder; otherwise the projects are the ones at this level.
  const shown = sorted.filter((p) => ofStack(p) && (q ? p.name.toLowerCase().includes(q) : (p.folder ?? null) === inFolder));
  const folderItems = useMemo(() => {
    const list = folders.map((name) => ({ name, projects: sorted.filter((p) => p.folder === name) }));
    // Folders in the sort's terms: by name, or by their latest project.
    return sort === "name" ? list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      : list.sort((a, b) => (b.projects[0]?.updatedAt ?? 0) - (a.projects[0]?.updatedAt ?? 0));
  }, [folders, sorted, sort]);
  const showFolders = !q && !inFolder && stack === "all" && !selecting;

  // One open in another tab can't be deleted from here. The open one can: it goes last, and with
  // nothing left Start a project asks for the next (StartProjectDialog.tsx).
  const selectable = (p: ProjectMeta) => !p.elsewhere;
  const chosen = projects.filter((p) => picked.has(p.id) && selectable(p));
  // Moving doesn't touch a project's files: the open one can move too.
  const movable = projects.filter((p) => picked.has(p.id));
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); setAnchor(null); };
  const pickAll = () => setPicked(new Set(shown.filter(selectable).map((p) => p.id)));
  // A click toggles one; shift-click takes everything shown between it and the last one clicked.
  const pick = (p: ProjectMeta, range: boolean) => {
    setSelecting(true);
    const next = new Set(picked);
    const from = anchor ? shown.findIndex((x) => x.id === anchor) : -1;
    const to = shown.findIndex((x) => x.id === p.id);
    if (range && from >= 0 && to >= 0) {
      for (const x of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) if (selectable(x)) next.add(x.id);
    } else if (next.has(p.id)) next.delete(p.id);
    else next.add(p.id);
    setPicked(next);
    setAnchor(p.id);
  };

  // Closing clears the details, search, stack filter, folder and any selection.
  const close = () => { setOpen(false); setDetailId(null); setDetailTab("overview"); setQuery(""); setStack("all"); setFolder(null); stopSelecting(); };
  const startNew = () => { close(); openWpDialog({ kind: "new" }); };
  const newFolder = async () => { const name = await createFolder("New folder"); setRenamingFolder(name); };
  // "Projects" in the breadcrumb takes a dragged project out of its folder.
  const top = useDropTarget((id) => void moveToFolder([id], null));

  const grid = view === "grid";
  const itemProps = (p: ProjectMeta) => ({
    p, current: p.id === projectId, busy, onOpen: close, selecting, selectable: selectable(p), picked: picked.has(p.id),
    onPick: (range: boolean) => pick(p, range), folders, showFolder: !!q, onDetails: () => { setDetailId(p.id); setDetailTab("overview"); },
  });
  const folderProps = (f: { name: string; projects: ProjectMeta[] }) => ({
    name: f.name, projects: f.projects, onOpen: () => setFolder(f.name), disabled: selecting,
    renaming: renamingFolder === f.name, onRenamed: () => setRenamingFolder(null), onRename: () => setRenamingFolder(f.name),
  });
  if (startOver && open) close();
  const empty = shown.length === 0 && !(showFolders && folderItems.length);
  const detail = projects.find((p) => p.id === detailId);
  const openDetail = () => {
    if (!detail) return;
    const p = detail;
    close();
    if (p.id === projectId) return;
    if (p.elsewhere) { askToMove(p); return; }
    void openProject(p.id).catch((e) => console.error("[factory] open project", e));
  };

  if (guest) { if (open) close(); return null; }

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogContent
        className="sm:h-[min(720px,90dvh)] sm:max-w-[880px]"
        // Esc stops selecting first, then leaves a folder, and closes the dialog only after that.
        onEscapeKeyDown={(e) => { if (detail) { e.preventDefault(); setDetailId(null); } else if (selecting) { e.preventDefault(); stopSelecting(); } else if (inFolder && !renamingFolder) { e.preventDefault(); setFolder(null); } }}
        onKeyDown={(e) => {
          // ⌘A / Ctrl+A selects every project shown, selecting or not (a text field keeps its own).
          if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "a") return;
          const t = e.target as HTMLElement;
          if (t.closest("input, textarea, [contenteditable='true']")) return;
          e.preventDefault();
          setSelecting(true);
          pickAll();
        }}
      >
        <DialogHeader className="gap-3 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="mr-auto flex min-w-0 items-center gap-1">
              {detail ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setDetailId(null)} className="-ml-2 gap-1 px-2 text-base font-semibold text-muted-foreground hover:text-foreground">
                    <ChevronLeft className="size-4" /> Projects
                  </Button>
                  <span className="text-muted-foreground">/</span>
                  <span className="flex min-w-0 items-center gap-1.5 pl-1"><ProjectMark kind={detail.kind} className="size-4 shrink-0" /><span className="truncate">{detail.name}</span></span>
                </>
              ) : inFolder ? (
                <>
                  <Button
                    variant="ghost" size="sm" onClick={() => setFolder(null)} {...top.props}
                    className={cn("-ml-2 gap-1 px-2 text-base font-semibold text-muted-foreground hover:text-foreground", top.over && "ring-2 ring-agent")}
                  >
                    <ChevronLeft className="size-4" /> Projects
                  </Button>
                  <span className="text-muted-foreground">/</span>
                  <span className="flex min-w-0 items-center gap-1.5 pl-1"><Folder className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{inFolder}</span></span>
                </>
              ) : "Projects"}
            </DialogTitle>
            {!detail && <div className="flex w-full items-center gap-1.5 sm:w-auto">
              <InputGroup className="h-8 min-w-0 flex-1 sm:w-56 sm:flex-none">
                <InputGroupAddon><Search /></InputGroupAddon>
                <InputGroupInput autoFocus aria-label="Find a project" placeholder="Find a project" value={query} onChange={(e) => setQuery(e.target.value)} className="text-ui md:text-ui" />
              </InputGroup>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" aria-label={`Sort: ${SORTS[sort].label}`} className="gap-1.5 px-2.5 text-xs sm:px-3">
                    <ArrowUpDown /><span className="hidden sm:inline">{SORTS[sort].label}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuLabel className="text-2xs text-muted-foreground">Sort by</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={sort} onValueChange={(v) => prefer({ sort: v as Sort })}>
                    {(Object.keys(SORTS) as Sort[]).map((k) => <DropdownMenuRadioItem key={k} value={k} className="text-ui">{SORTS[k].label}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && prefer({ view: v as View })} aria-label="View">
                <ToggleGroupItem value="grid" aria-label="Grid" className="px-2"><LayoutGrid /></ToggleGroupItem>
                <ToggleGroupItem value="list" aria-label="List" className="px-2"><List /></ToggleGroupItem>
              </ToggleGroup>
              {!inFolder && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button size="icon-sm" variant="outline" aria-label="New folder" onClick={() => void newFolder()} disabled={selecting}><FolderPlus /></Button>
                  </TooltipTrigger>
                  <TooltipContent>New folder</TooltipContent>
                </Tooltip>
              )}
              <Button size="sm" variant={selecting ? "secondary" : "outline"} aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                {selecting ? "Done" : "Select"}
              </Button>
            </div>}
          </div>
          <DialogDescription className={detail ? "" : "sr-only"}>{detail ? `${kindOf(kindId(detail)).label} project settings` : "Every project in this browser, in folders. Open one, rename it, move it or delete it."}</DialogDescription>
          {!detail && stacks.length > 1 && (
            <ToggleGroup type="single" variant="outline" size="sm" value={stack} onValueChange={(v) => setStack(v || "all")} aria-label="Stack" className="flex-wrap">
              <ToggleGroupItem value="all" className="px-3 text-xs">All <span className="text-muted-foreground">{projects.length}</span></ToggleGroupItem>
              {stacks.map(([k, n]) => (
                <ToggleGroupItem key={k} value={k} className="gap-1.5 px-3 text-xs">
                  <ProjectMark kind={k} className="size-3" />{kindOf(k).label} <span className="text-muted-foreground">{n}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {busy && <p className="text-xs text-muted-foreground">The agent is working. You can switch projects when it's done.</p>}
        </DialogHeader>
        <DialogBody className="border-t pt-4">
          {detail ? (
            <ProjectSettings key={detail.id} project={detail} current={detail.id === projectId} busy={busy} onOpen={openDetail} tab={detailTab} onTab={setDetailTab} />
          ) : empty && q ? (
            <Empty className="border">
              <EmptyDescription>No project called “{query.trim()}”.</EmptyDescription>
              <Button size="sm" variant="outline" onClick={startNew}><Plus /> New project</Button>
            </Empty>
          ) : empty && inFolder ? (
            <Empty className="border">
              <EmptyDescription>Nothing in “{inFolder}” yet. Drag a project here, or use Move to in its menu.</EmptyDescription>
            </Empty>
          ) : grid ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {!q && !inFolder && stack === "all" && !selecting && (
                <li className="h-full">
                  <button
                    type="button"
                    onClick={startNew}
                    disabled={busy}
                    className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-ui text-muted-foreground outline-none transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
                  >
                    <Plus className="size-5" />
                    New project
                    <span className="text-2xs">Any stack, GitHub or a folder</span>
                  </button>
                </li>
              )}
              {showFolders && folderItems.map((f) => <FolderCard key={f.name} {...folderProps(f)} />)}
              {shown.map((p) => <ProjectCard key={p.id} {...itemProps(p)} />)}
            </ul>
          ) : (
            <div className="-mx-2 -mt-4">
              {/* Column headers that sort: the same grid as the rows (ProjectTiles.tsx LIST_COLS). */}
              <div className={cn(LIST_COLS, "sticky top-0 z-10 h-9 border-b bg-background pr-10 pl-2 text-2xs font-medium text-muted-foreground")}>
                <SortHead label="Name" k="name" sort={sort} onSort={(k) => prefer({ sort: k })} />
                <SortHead label="Stack" k="stack" sort={sort} onSort={(k) => prefer({ sort: k })} className="hidden sm:flex" />
                <SortHead label="Last edited" k="edited" sort={sort} onSort={(k) => prefer({ sort: k })} />
              </div>
              <ul className="flex flex-col divide-y divide-border/50 pt-1">
                {!q && !inFolder && stack === "all" && !selecting && <NewProjectRow onClick={startNew} disabled={busy} />}
                {showFolders && folderItems.map((f) => <FolderRow key={f.name} {...folderProps(f)} />)}
                {shown.map((p) => <ProjectRow key={p.id} {...itemProps(p)} />)}
              </ul>
            </div>
          )}
        </DialogBody>
        {!detail && selecting && (
          <DialogFooter className="flex-row items-center gap-3 sm:justify-start">
            <span className="text-ui font-medium tabular-nums">{picked.size} selected</span>
            <Button size="inline" variant="link" className="text-ui text-muted-foreground hover:text-foreground" onClick={pickAll}>Select all</Button>
            <Button size="inline" variant="link" className="text-ui text-muted-foreground hover:text-foreground" onClick={() => setPicked(new Set())} disabled={!picked.size}>Clear</Button>
            <MoveMenu ids={movable.map((p) => p.id)} folders={folders} inFolder={inFolder} onMoved={stopSelecting} />
            <Button size="sm" variant="destructive" disabled={!chosen.length || busy} onClick={() => setConfirm(true)}>
              Delete {chosen.length || ""}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
      <DeleteProjectsDialog projects={chosen} open={confirm} onOpenChange={setConfirm} onDeleted={stopSelecting} />
    </Dialog>
  );
}

/** A list column's header: sorts by it, with an arrow while it's the sort. */
function SortHead({ label, k, sort, onSort, className }: { label: string; k: Sort; sort: Sort; onSort: (k: Sort) => void; className?: string }) {
  const on = sort === k;
  return (
    <button
      type="button"
      onClick={() => onSort(k)}
      aria-pressed={on}
      className={cn("flex w-fit items-center gap-1 rounded-sm outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50", on && "text-foreground", className)}
    >
      {label}
      {on && (k === "name" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );
}

/** The selection's Move to: a folder, a new one, or out to the top level. */
function MoveMenu({ ids, folders, inFolder, onMoved }: { ids: string[]; folders: string[]; inFolder: string | null; onMoved: () => void }) {
  const [naming, setNaming] = useState(false);
  const move = (to: string | null) => void moveToFolder(ids, to).then(onMoved);
  return (
    <DropdownMenu onOpenChange={(o) => { if (!o) setNaming(false); }}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="ml-auto" disabled={!ids.length}>Move to</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {naming ? (
          <div className="p-1">
            <NameInput initial="New folder" onDone={(name) => { setNaming(false); if (name) void createFolder(name, ids).then(onMoved); }} />
          </div>
        ) : (
          <>
            {folders.filter((f) => f !== inFolder).map((f) => (
              <DropdownMenuItem key={f} onSelect={() => move(f)} className="text-ui"><Folder /> <span className="truncate">{f}</span></DropdownMenuItem>
            ))}
            {inFolder && <DropdownMenuItem onSelect={() => move(null)} className="text-ui">Out of “{inFolder}”</DropdownMenuItem>}
            {(folders.some((f) => f !== inFolder) || inFolder) && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setNaming(true); }} className="text-ui"><FolderPlus /> New folder…</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
