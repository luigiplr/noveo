// All projects (⌘O, the project menu, /projects): every project on this disk as a card with
// its latest preview, its stack and when it was last edited. Search, a filter by stack (shown
// once there is more than one), and per card: open, rename, delete. The first card starts a
// new project. Covers come from each project's checkpoints (src/ui/checkpoints.ts).
import { useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { kindOf, DEFAULT_KIND } from "@/kinds";
import { ago } from "@/ui/checkpointList";
import { coverOf } from "@/ui/checkpoints";
import { deleteProject, type getState, openProject, renameProject, useFactory } from "@/ui/factory";

type ProjectMeta = ReturnType<typeof getState>["projects"][number];
import { cn } from "@/ui/utils";
import { askToMove } from "@/ui/projectMove";
import { openWpDialog } from "@/wp/dialogs";
import { NameInput } from "./ProjectSwitcher";
import { ProjectMark } from "./wp/ProjectMark";
import { registerSlashCommand } from "./chat/commands";

const OPEN = "noveo:all-projects";
/** Opens All projects. */
export const openAllProjects = () => window.dispatchEvent(new CustomEvent(OPEN));

registerSlashCommand({ id: "projects", description: "All your projects", icon: Search, run: () => { openAllProjects(); } });

const kindId = (p: ProjectMeta) => p.kind ?? DEFAULT_KIND;

export function AllProjects() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [stack, setStack] = useState("all");
  const projects = useFactory((s) => s.projects);
  const projectId = useFactory((s) => s.projectId);
  const busy = useFactory((s) => s.busy);

  useEffect(() => {
    const show = () => setOpen(true);
    // ⌘O / Ctrl+O, anywhere in the app (the browser's own Open file is no use here).
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(OPEN, show); window.removeEventListener("keydown", onKey); };
  }, []);

  const sorted = useMemo(() => [...projects].sort((a, b) => b.updatedAt - a.updatedAt), [projects]);
  // The stacks on this disk, by how many projects use each.
  const stacks = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of projects) n.set(kindId(p), (n.get(kindId(p)) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
  }, [projects]);
  const q = query.trim().toLowerCase();
  const shown = sorted.filter((p) => (stack === "all" || kindId(p) === stack) && (!q || p.name.toLowerCase().includes(q)));

  // Closing clears the search and the stack filter.
  const close = () => { setOpen(false); setQuery(""); setStack("all"); };
  const startNew = () => { close(); openWpDialog({ kind: "new" }); };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogContent className="sm:h-[min(720px,90dvh)] sm:max-w-[880px]">
        <DialogHeader className="gap-3 pb-3">
          <div className="flex flex-wrap items-center gap-3">
            <DialogTitle className="mr-auto">Projects</DialogTitle>
            <InputGroup className="h-8 w-full sm:w-60">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput autoFocus aria-label="Find a project" placeholder="Find a project" value={query} onChange={(e) => setQuery(e.target.value)} className="text-ui md:text-ui" />
            </InputGroup>
          </div>
          <DialogDescription className="sr-only">Every project in this browser. Open one, rename it or delete it.</DialogDescription>
          {stacks.length > 1 && (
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
          {shown.length === 0 && q ? (
            <Empty className="border">
              <EmptyDescription>No project called “{query.trim()}”.</EmptyDescription>
              <Button size="sm" variant="outline" onClick={startNew}><Plus /> New project</Button>
            </Empty>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {!q && stack === "all" && (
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
              {shown.map((p) => (
                <ProjectCard key={p.id} p={p} current={p.id === projectId} busy={busy} onOpen={close} />
              ))}
            </ul>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function ProjectCard({ p, current, busy, onOpen }: { p: ProjectMeta; current: boolean; busy: boolean; onOpen: () => void }) {
  const [cover, setCover] = useState<string | null | undefined>(undefined);
  const [mode, setMode] = useState<"idle" | "rename" | "delete" | "working">("idle");
  // A project changes the moment its cover may have: read it again when it was edited.
  useEffect(() => {
    let gone = false;
    void coverOf(p.id).then((c) => { if (!gone) setCover(c); });
    return () => { gone = true; };
  }, [p.id, p.updatedAt]);

  const kind = kindId(p);
  const blocked = busy && !current;
  const line = p.elsewhere ? "Open in another tab" : p.wp?.site ? `Linked to ${new URL(p.wp.site).hostname}` : p.updatedAt ? `Edited ${ago(p.updatedAt)}` : "Not edited yet";
  const open = () => {
    if (current) return onOpen();
    if (blocked) return;
    if (p.elsewhere) { onOpen(); askToMove(p); return; }
    setMode("working");
    void openProject(p.id).then(onOpen, (e) => { console.error("[factory] open project", e); setMode("idle"); });
  };

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={open}
        disabled={blocked && !current}
        aria-current={current || undefined}
        className={cn(
          "flex w-full flex-col overflow-hidden rounded-xl border bg-card text-left outline-none transition-[border-color,box-shadow] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          current ? "border-agent/55" : "hover:border-foreground/25",
        )}
      >
        <span className="relative m-1.5 mb-0 block aspect-[4/3] overflow-hidden rounded-lg border bg-surface">
          {cover === undefined ? <Skeleton className="absolute inset-0 rounded-none" />
            : cover ? <img src={cover} alt="" className="size-full object-cover object-top" />
            : <span className="grid size-full place-items-center"><ProjectMark kind={kind} className="size-7 text-muted-foreground/40" /></span>}
          {mode === "working" && <span className="absolute inset-0 grid place-items-center bg-background/60"><Spinner className="size-5" /></span>}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 px-3 pt-2 pb-2.5">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 truncate text-ui font-medium">{p.name}</span>
            {current && <span className="ml-auto shrink-0 text-2xs text-agent">Open</span>}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
            <ProjectMark kind={kind} className="size-3" />
            <span className="truncate">{kindOf(kind).label} · {line}</span>
          </span>
        </span>
      </button>

      {mode === "rename" && (
        <div className="absolute inset-x-1.5 bottom-1.5 rounded-lg border bg-popover p-1 shadow-md">
          <NameInput initial={p.name} onDone={(name) => { setMode("idle"); if (name && name !== p.name) void renameProject(p.id, name); }} />
        </div>
      )}
      {mode === "delete" && (
        <div className="absolute inset-x-1.5 bottom-1.5 flex flex-col gap-2 rounded-lg border bg-popover p-2.5 shadow-md" role="alertdialog" aria-label={`Delete ${p.name}?`}>
          <span className="text-xs">Delete {p.name}? Its files and history go too.</span>
          <span className="flex justify-end gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setMode("idle")}>Keep</Button>
            <Button size="xs" variant="destructive" onClick={() => { setMode("working"); void deleteProject(p.id).catch((e) => { console.error("[factory] delete project", e); setMode("idle"); }); }}>Delete</Button>
          </span>
        </div>
      )}

      {!p.elsewhere && mode === "idle" && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-xs"
              variant="secondary"
              aria-label={`More for ${p.name}`}
              className="absolute top-3 right-3 opacity-0 shadow-xs group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onSelect={() => setMode("rename")} className="text-ui">Rename</DropdownMenuItem>
            {!current && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setMode("delete")} className="text-ui">Delete…</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
