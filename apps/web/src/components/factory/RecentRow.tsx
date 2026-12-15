// A Recent row in the project menu. Selecting it opens the project. Hovering or focusing it
// swaps the date for a trash button (or press Delete), and the row turns into "Delete it?" in
// place, so the menu stays open and several can go in a row. It is one menu item throughout,
// so keyboard focus stays on it: Enter confirms.
import { useState, type MouseEvent } from "react";
import Check from "lucide-react/icons/check";
import Trash2 from "lucide-react/icons/trash";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { deleteProject, type getState } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ProjectMark } from "./wp/ProjectMark";

type ProjectMeta = ReturnType<typeof getState>["projects"][number];

/** A click on a button inside the row does only that button's job, never the row's. */
const only = (fn: () => void) => (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); fn(); };

export function RecentRow({ p, current, disabled, when, onOpen }: {
  p: ProjectMeta;
  current: boolean;
  /** Switching is blocked for now (the agent is working, or Linux is starting). */
  disabled: boolean;
  when: string;
  onOpen: () => void;
}) {
  const [mode, setMode] = useState<"idle" | "confirm" | "working">("idle");
  const canDelete = !current && !p.elsewhere && !disabled;
  const remove = () => {
    setMode("working");
    deleteProject(p.id).then(
      () => toast.success(`Deleted ${p.name}`),
      (e: unknown) => { console.error("[factory] delete project", e); setMode("idle"); },
    );
  };

  return (
    <DropdownMenuItem
      onSelect={(e) => { if (mode === "idle") onOpen(); else e.preventDefault(); }}
      onKeyDown={(e) => {
        if (mode === "idle" && canDelete && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); setMode("confirm"); }
        else if (mode === "confirm" && e.key === "Enter") { e.preventDefault(); remove(); }
      }}
      disabled={disabled && !current}
      className={cn("group gap-2 text-ui", mode !== "idle" && "bg-destructive/8 data-[highlighted]:bg-destructive/10")}
    >
      {mode === "idle" ? (
        <>
          <ProjectMark kind={p.kind} className={cn("size-3.5", current ? "text-foreground" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          {current ? <Check className="size-3.5 shrink-0" />
            : <span className={cn("shrink-0 text-2xs text-muted-foreground", canDelete && "group-data-[highlighted]:hidden")}>{p.elsewhere ? "other tab" : when}</span>}
          {canDelete && (
            <Button
              size="icon-xs"
              variant="ghost"
              tabIndex={-1}
              aria-label={`Delete ${p.name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={only(() => setMode("confirm"))}
              className="-my-1 -mr-1 hidden text-muted-foreground group-data-[highlighted]:inline-flex hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 />
            </Button>
          )}
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">Delete {p.name}?</span>
          {mode === "working" ? <Spinner className="text-muted-foreground" /> : (
            <span className="-my-1 -mr-1 flex shrink-0 gap-1">
              <Button size="xs" variant="ghost" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={only(() => setMode("idle"))}>Keep</Button>
              <Button size="xs" variant="destructive" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={only(remove)}>Delete</Button>
            </span>
          )}
        </>
      )}
    </DropdownMenuItem>
  );
}
