// All projects' items (AllProjects.tsx): a project as a card (grid) or a row (list), a folder
// the same two ways, and the menu they share. A project can be dragged onto a folder to move it
// there, or onto "Projects" in the breadcrumb to take it out. Covers come from each project's
// checkpoints (src/ui/checkpoints.ts).
import { useEffect, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import Folder from "lucide-react/icons/folder";
import FolderInput from "lucide-react/icons/folder-input";
import FolderPlus from "lucide-react/icons/folder-plus";
import MoreHorizontal from "lucide-react/icons/ellipsis";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Settings2 from "lucide-react/icons/settings-2";
import Trash2 from "lucide-react/icons/trash";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { kindOf, DEFAULT_KIND } from "@/kinds";
import { ago } from "@/ui/checkpointList";
import { coverOf } from "@/ui/checkpoints";
import { deleteProject, type getState, openProject, renameProject } from "@/ui/factory";
import { createFolder, deleteFolder, moveToFolder, renameFolder } from "@/ui/projectFolders";
import { askToMove } from "@/ui/projectMove";
import { cn } from "@/ui/utils";
import { NameInput } from "./NameInput";
import { ProjectMark } from "./wp/ProjectMark";
import { StackPicture } from "./StackPicture";

export type ProjectMeta = ReturnType<typeof getState>["projects"][number];
export const kindId = (p: ProjectMeta) => p.kind ?? DEFAULT_KIND;

/** The drag's payload: a project's id. */
const DRAG = "application/x-noveo-project";

function useCover(id: string, updatedAt: number) {
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  // A project changes the moment its cover may have: read it again when it was edited.
  useEffect(() => {
    let gone = false;
    void coverOf(id).then((c) => { if (!gone) setCover(c); });
    return () => { gone = true; };
  }, [id, updatedAt]);
  return cover;
}

/** `animated`: the full-size Overview placeholder gathers the stack's logo in points; cards stay static. */
export function ProjectCover({ p, className, animated = false }: { p: ProjectMeta; className?: string; animated?: boolean }) {
  const cover = useCover(p.id, p.updatedAt);
  return (
    <span className={cn("relative block overflow-hidden border bg-surface", className)}>
      {cover === undefined ? <Skeleton className="absolute inset-0 rounded-none" />
        : cover ? <img src={cover} alt="" className="size-full object-cover object-top" />
        : animated ? <StackPicture kind={kindId(p)} className="absolute inset-0" />
        : <span className="grid size-full place-items-center"><ProjectMark kind={kindId(p)} className="size-[34%] min-w-3 max-w-7 text-muted-foreground/60" /></span>}
    </span>
  );
}

/** Where a folder can be dropped on: the target's highlight, and the handlers. */
export function useDropTarget(onDrop: (id: string) => void) {
  const [over, setOver] = useState(false);
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(DRAG);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => { setOver(false); const id = e.dataTransfer.getData(DRAG); if (id) { e.preventDefault(); onDrop(id); } },
    },
  };
}

type ItemProps = {
  p: ProjectMeta;
  current: boolean;
  busy: boolean;
  onOpen: () => void;
  selecting: boolean;
  selectable: boolean;
  picked: boolean;
  /** Toggle this one, or with `range` select everything up to the last one picked. */
  onPick: (range: boolean) => void;
  folders: string[];
  /** Shows the folder it's in (search results span every folder). */
  showFolder?: boolean;
  /** Opens this project's details inside All projects. */
  onDetails: () => void;
};

/** A project's open, rename and delete, and its menu, the same for a card and a row. */
function useProject({ p, current, busy, onOpen }: ItemProps) {
  const [mode, setMode] = useState<"idle" | "rename" | "delete" | "working">("idle");
  const blocked = busy && !current;
  const open = () => {
    if (current) return onOpen();
    if (blocked) return;
    if (p.elsewhere) { onOpen(); askToMove(p); return; }
    setMode("working");
    void openProject(p.id).then(onOpen, (e) => { console.error("[factory] open project", e); setMode("idle"); });
  };
  const remove = () => { setMode("working"); void deleteProject(p.id).catch((e) => { console.error("[factory] delete project", e); setMode("idle"); }); };
  return { mode, setMode, blocked, open, remove };
}

function statusLine(p: ProjectMeta) {
  return p.elsewhere ? "Open in another tab" : p.wp?.site ? `Linked to ${new URL(p.wp.site).hostname}` : p.updatedAt ? `Edited ${ago(p.updatedAt)}` : "Not edited yet";
}

function ProjectMenu({ p, folders, onDetails, onRename, onDelete, className }: { p: ProjectMeta; folders: string[]; onDetails: () => void; onRename: () => void; onDelete: () => void; className?: string }) {
  const [naming, setNaming] = useState(false);
  return (
    <DropdownMenu modal={false} onOpenChange={(o) => { if (!o) setNaming(false); }}>
      <DropdownMenuTrigger asChild>
        <Button size="icon-xs" variant="secondary" aria-label={`More for ${p.name}`} className={cn("shadow-xs", className)}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={onDetails} className="text-ui"><Settings2 /> Project settings</DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename} className="text-ui"><Pencil /> Rename</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="text-ui"><FolderInput /> Move to</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-48">
            {naming ? (
              <div className="p-1">
                <NameInput initial="New folder" onDone={(name) => { setNaming(false); if (name) void createFolder(name, [p.id]); }} />
              </div>
            ) : (
              <>
                {folders.map((f) => (
                  <DropdownMenuItem key={f} disabled={p.folder === f} onSelect={() => void moveToFolder([p.id], f)} className="text-ui">
                    <Folder /> <span className="truncate">{f}</span>
                  </DropdownMenuItem>
                ))}
                {p.folder && <DropdownMenuItem onSelect={() => void moveToFolder([p.id], null)} className="text-ui">Out of “{p.folder}”</DropdownMenuItem>}
                {(folders.length > 0 || p.folder) && <DropdownMenuSeparator />}
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setNaming(true); }} className="text-ui"><FolderPlus /> New folder…</DropdownMenuItem>
              </>
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete} className="text-ui"><Trash2 /> Delete…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DeleteAsk({ name, open, onKeep, onDelete, className }: { name: string; open?: boolean; onKeep: () => void; onDelete: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 rounded-lg border bg-popover p-2.5 shadow-md", className)} role="alertdialog" aria-label={`Delete ${name}?`}>
      <span className="text-xs">Delete {name}? Its files and history go too.{open ? " This tab switches to your latest other project." : ""}</span>
      <span className="flex justify-end gap-1.5">
        <Button size="xs" variant="ghost" onClick={onKeep}>Keep</Button>
        <Button size="xs" variant="destructive" onClick={onDelete}>Delete</Button>
      </span>
    </div>
  );
}

function Pick({ name, picked, selecting, onPick, className }: { name: string; picked: boolean; selecting: boolean; onPick: (range: boolean) => void; className?: string }) {
  return (
    <Checkbox
      checked={picked}
      aria-label={`Select ${name}`}
      // The click (or Space) picks it here, so shift-click can select a range.
      onClick={(e) => { e.preventDefault(); onPick(e.shiftKey); }}
      className={cn("size-[18px] bg-background shadow-xs dark:bg-background", !selecting && !picked && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100", className)}
    />
  );
}

const dragProps = (p: ProjectMeta, on: boolean) => on ? {
  draggable: true,
  onDragStart: (e: DragEvent) => { e.dataTransfer.setData(DRAG, p.id); e.dataTransfer.effectAllowed = "move"; },
} : {};

export function ProjectCard(props: ItemProps) {
  const { p, current, selecting, selectable, picked, onPick, folders, showFolder, onDetails } = props;
  const { mode, setMode, blocked, open, remove } = useProject(props);
  const kind = kindId(p);
  return (
    <li className="group relative" {...dragProps(p, !selecting && mode === "idle" && !p.elsewhere)}>
      <button
        type="button"
        onClick={(e: MouseEvent) => { if (!selecting) open(); else if (selectable) onPick(e.shiftKey); }}
        disabled={selecting ? !selectable : blocked && !current}
        aria-current={current || undefined}
        aria-pressed={selecting && selectable ? picked : undefined}
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-xl border bg-card text-left outline-none transition-[border-color,box-shadow] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          picked ? "border-agent ring-1 ring-agent" : current ? "border-agent/55" : "hover:border-foreground/25",
        )}
      >
        <span className="relative m-1.5 mb-0 block">
          <ProjectCover p={p} className="aspect-[4/3] rounded-lg" />
          {mode === "working" && <span className="absolute inset-0 grid place-items-center rounded-lg bg-background/60"><Spinner className="size-5" /></span>}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 px-3 pt-2 pb-2.5">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-ui font-medium">{p.name}</span>
            {current && <span className="ml-auto shrink-0 text-2xs text-agent">Open</span>}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
            <ProjectMark kind={kind} className="size-3" />
            <span className="truncate">{kindOf(kind).label} · {showFolder && p.folder ? `${p.folder} · ` : ""}{statusLine(p)}</span>
          </span>
        </span>
      </button>
      {selectable && mode === "idle" && <Pick name={p.name} picked={picked} selecting={selecting} onPick={onPick} className="absolute top-3 left-3" />}
      {mode === "rename" && (
        <div className="absolute inset-x-1.5 bottom-1.5 rounded-lg border bg-popover p-1 shadow-md">
          <NameInput initial={p.name} onDone={(name) => { setMode("idle"); if (name && name !== p.name) void renameProject(p.id, name); }} />
        </div>
      )}
      {mode === "delete" && <DeleteAsk name={p.name} open={current} onKeep={() => setMode("idle")} onDelete={remove} className="absolute inset-x-1.5 bottom-1.5" />}
      {!p.elsewhere && mode === "idle" && !selecting && (
        <ProjectMenu
          p={p} folders={folders} onDetails={onDetails} onRename={() => setMode("rename")} onDelete={() => setMode("delete")}
          className="absolute top-3 right-3 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
        />
      )}
    </li>
  );
}

/** The list's columns (AllProjects.tsx draws the header on the same grid): name, stack, last edited. */
export const LIST_COLS = "grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_8.5rem]";
const ROW = cn(LIST_COLS, "h-11 w-full rounded-md pr-10 pl-2 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60");
/** The thumbnail's place in a row: the checkbox sits over it, so the row needs no gutter for one. */
const THUMB = "relative aspect-[4/3] w-9 shrink-0";
const PICK_ON_THUMB = "absolute top-1/2 left-[17px] -translate-y-1/2";

export function ProjectRow(props: ItemProps) {
  const { p, current, selecting, selectable, picked, onPick, folders, showFolder, onDetails } = props;
  const { mode, setMode, blocked, open, remove } = useProject(props);
  const kind = kindId(p);
  return (
    <li className="group relative" {...dragProps(p, !selecting && mode === "idle" && !p.elsewhere)}>
      <button
        type="button"
        onClick={(e: MouseEvent) => { if (!selecting) open(); else if (selectable) onPick(e.shiftKey); }}
        disabled={selecting ? !selectable : blocked && !current}
        aria-current={current || undefined}
        aria-pressed={selecting && selectable ? picked : undefined}
        className={cn(ROW, picked ? "bg-agent/10" : "hover:bg-accent/60")}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className={THUMB}>
            <ProjectCover p={p} className={cn("size-full rounded-[5px] transition-opacity", (selecting || picked) && selectable && "opacity-40")} />
            {mode === "working" && <span className="absolute inset-0 grid place-items-center rounded-[5px] bg-background/60"><Spinner className="size-3.5" /></span>}
          </span>
          <span className="truncate text-ui font-medium">{p.name}</span>
          {current && <span className="shrink-0 rounded-full bg-agent/12 px-1.5 py-px text-2xs font-medium text-agent">Open</span>}
          {showFolder && p.folder && <span className="hidden shrink-0 items-center gap-1 text-2xs text-muted-foreground sm:flex"><Folder className="size-3" />{p.folder}</span>}
        </span>
        <span className="hidden min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:flex">
          <ProjectMark kind={kind} className="size-3 shrink-0" /><span className="truncate">{kindOf(kind).label}</span>
        </span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{p.elsewhere ? "In another tab" : statusLine(p).replace(/^Edited /, "")}</span>
      </button>
      {selectable && mode === "idle" && <Pick name={p.name} picked={picked} selecting={selecting} onPick={onPick} className={PICK_ON_THUMB} />}
      {mode === "rename" && (
        <div className="absolute inset-y-0.5 right-10 left-14 z-10 rounded-lg border bg-popover p-1 shadow-md">
          <NameInput initial={p.name} onDone={(name) => { setMode("idle"); if (name && name !== p.name) void renameProject(p.id, name); }} />
        </div>
      )}
      {mode === "delete" && <DeleteAsk name={p.name} open={current} onKeep={() => setMode("idle")} onDelete={remove} className="absolute top-full right-2 z-10 w-64" />}
      {!p.elsewhere && mode === "idle" && !selecting && (
        <ProjectMenu
          p={p} folders={folders} onDetails={onDetails} onRename={() => setMode("rename")} onDelete={() => setMode("delete")}
          className="absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
        />
      )}
    </li>
  );
}

/** The list's first row: a new project. */
export function NewProjectRow({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <li>
      <button type="button" aria-label="New project" onClick={onClick} disabled={disabled} className={cn(ROW, "text-muted-foreground hover:bg-accent/60 hover:text-foreground disabled:opacity-50")}>
        <span className="flex min-w-0 items-center gap-3">
          <span className={cn(THUMB, "grid place-items-center rounded-[5px] border border-dashed")}><Plus className="size-3.5" /></span>
          <span className="text-ui">New project</span>
        </span>
      </button>
    </li>
  );
}

type FolderProps = { name: string; projects: ProjectMeta[]; onOpen: () => void; renaming: boolean; onRenamed: () => void; disabled?: boolean };

function FolderMenu({ name, onRename, className }: { name: string; onRename: () => void; className?: string }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="icon-xs" variant="secondary" aria-label={`More for ${name}`} className={cn("shadow-xs", className)}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onSelect={onRename} className="text-ui"><Pencil /> Rename</DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Its projects stay: they go back to the top level. */}
        <DropdownMenuItem variant="destructive" onSelect={() => void deleteFolder(name)} className="text-ui"><Trash2 /> Delete folder</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FolderShell({ name, renaming, onRenamed, onRename, children, menuClass, over, dropProps }: {
  name: string; renaming: boolean; onRenamed: () => void; onRename: () => void; children: ReactNode; menuClass: string; over: boolean; dropProps: ReturnType<typeof useDropTarget>["props"];
}) {
  return (
    <li className={cn("group relative rounded-xl", over && "ring-2 ring-agent")} {...dropProps}>
      {children}
      {renaming ? (
        <div className="absolute inset-x-1.5 bottom-1.5 z-10 rounded-lg border bg-popover p-1 shadow-md">
          <NameInput initial={name} onDone={(next) => { onRenamed(); if (next && next !== name) void renameFolder(name, next); }} />
        </div>
      ) : (
        <FolderMenu name={name} onRename={onRename} className={cn("opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100", menuClass)} />
      )}
    </li>
  );
}

/** A folder in the grid: up to four of its projects' covers, its name and how many it holds. */
export function FolderCard({ name, projects, onOpen, renaming, onRenamed, disabled, onRename }: FolderProps & { onRename: () => void }) {
  const drop = useDropTarget((id) => void moveToFolder([id], name));
  const latest = projects.slice(0, 4);
  return (
    <FolderShell name={name} renaming={renaming} onRenamed={onRenamed} onRename={onRename} over={drop.over} dropProps={drop.props} menuClass="absolute top-3 right-3">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className="flex w-full flex-col overflow-hidden rounded-xl border bg-card text-left outline-none transition-colors hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60"
      >
        <span className="m-1.5 mb-0 grid aspect-[4/3] grid-cols-2 grid-rows-2 gap-1 rounded-lg border bg-surface p-1">
          {latest.map((p) => <ProjectCover key={p.id} p={p} className="rounded-[5px]" />)}
          {Array.from({ length: 4 - latest.length }, (_, k) => <span key={k} className="rounded-[5px] border border-dashed" />)}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 px-3 pt-2 pb-2.5">
          <span className="flex min-w-0 items-center gap-1.5 text-ui font-medium"><Folder className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{name}</span></span>
          <span className="text-2xs text-muted-foreground">{projects.length === 1 ? "1 project" : `${projects.length} projects`}</span>
        </span>
      </button>
    </FolderShell>
  );
}

export function FolderRow({ name, projects, onOpen, renaming, onRenamed, disabled, onRename }: FolderProps & { onRename: () => void }) {
  const drop = useDropTarget((id) => void moveToFolder([id], name));
  return (
    <FolderShell name={name} renaming={renaming} onRenamed={onRenamed} onRename={onRename} over={drop.over} dropProps={drop.props} menuClass="absolute top-1/2 right-1.5 -translate-y-1/2">
      <button type="button" onClick={onOpen} disabled={disabled} className={cn(ROW, "hover:bg-accent/60")}>
        <span className="flex min-w-0 items-center gap-3">
          <span className={cn(THUMB, "grid place-items-center rounded-[5px] border bg-surface")}><Folder className="size-4 text-muted-foreground" /></span>
          <span className="truncate text-ui font-medium">{name}</span>
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{projects.length}</span>
        </span>
        <span className="hidden text-xs text-muted-foreground sm:block">Folder</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{projects[0]?.updatedAt ? ago(projects[0].updatedAt) : "Empty"}</span>
      </button>
    </FolderShell>
  );
}
