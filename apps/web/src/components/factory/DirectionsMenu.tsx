// The Versions view's direction picker: the ways the project is being tried, side by side
// (src/ui/directions.ts). Pick one to switch to it; rename, remove, keep one, or compare two.
// The copy says "direction" and "keep this one", never git's words.
import { useEffect, useMemo, useState } from "react";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Columns2 from "lucide-react/icons/columns-2";
import Pencil from "lucide-react/icons/pencil";
import Split from "lucide-react/icons/split";
import Star from "lucide-react/icons/star";
import Trash2 from "lucide-react/icons/trash";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Direction } from "@/gitHistory";
import { useCollab } from "@/collab/session";
import { useFactory } from "@/ui/factory";
import { useCheckpoints } from "@/ui/checkpoints";
import { ago } from "@/ui/checkpointList";
import { versionTitle } from "@/ui/historyRows";
import * as dir from "@/ui/directions";
import { cn } from "@/ui/utils";
import { NameInput } from "./NameInput";
import { Spinner } from "@/components/ui/spinner";

const UNSAVED = "Save your edits in Files first";

/** Why switching can't happen now (a turn, a shared session), or null. Mirrors whyNotSwitch. */
export function useSwitchBlock(): string | null {
  const busy = useFactory((s) => s.busy);
  const collab = useCollab((s) => (s.phase === "idle" ? null : s.role));
  if (busy) return "Wait for the agent to finish.";
  if (collab) return collab === "owner" ? "Stop sharing to switch. Everyone in the session sees the same files." : "Leave the shared session to switch.";
  return null;
}

/** Runs a change of files with its toasts: unsaved edits in Files stop it first. */
async function changeFiles<T>(unsaved: number, fail: string, fn: () => Promise<T>): Promise<T | null> {
  if (unsaved) { toast.error(UNSAVED); return null; }
  try {
    return await fn();
  } catch (e) {
    toast.error(fail, { description: (e as Error).message });
    return null;
  }
}

export async function switchDirection(d: Direction, unsaved: number) {
  const back = dir.currentDirection();
  const r = await changeFiles(unsaved, "Couldn't switch", () => dir.switchTo(d.name));
  if (r && back && back.name !== d.name) toast.success(`Switched to ${d.label}`, { action: { label: "Undo", onClick: () => void switchDirection(back, 0) } });
}

/** "Try another way from here": a new direction from a version. */
export async function tryAnotherWay(sha: string, unsaved: number) {
  const r = await changeFiles(unsaved, "Couldn't start a new direction", () => dir.tryFrom(sha));
  if (r) toast.success(`Started ${r.direction.label}`, { description: "Your other directions are still here." });
}

async function keepDirection(d: Direction, unsaved: number) {
  const r = await changeFiles(unsaved, "Couldn't keep it", () => dir.keep(d.name));
  if (r) toast.success(`Kept ${d.label}`, { description: "It's the main line now." });
}

export function DirectionsMenu({ unsaved, onCompare }: { unsaved: number; onCompare: (a: string, b: string) => void }) {
  const list = dir.useDirections();
  const versions = useFactory((s) => s.versions);
  const checkpoints = useCheckpoints();
  const blocked = useSwitchBlock();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  // Read again after every version (a turn's commit moves its direction) and on opening.
  useEffect(() => { void dir.loadDirections(); }, [versions, open]);

  const cps = useMemo(() => new Map(checkpoints.map((c) => [c.sha, c])), [checkpoints]);
  const current = list.find((d) => d.current);
  if (!current) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setWorking(true);
    try { await fn(); } finally { setWorking(false); }
  };
  const quiet = (fail: string, fn: () => Promise<void>) => run(() => fn().catch((e) => { toast.error(fail, { description: (e as Error).message }); }));

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) { setEditing(null); setConfirm(null); }
      }}
      modal={false}
    >
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-xs text-foreground hover:bg-accent data-[state=open]:bg-accent">
          {working ? <Spinner className="text-muted-foreground" /> : <Split className="size-3.5 shrink-0 text-muted-foreground" />}
          <span className="min-w-0 flex-1 truncate text-left">{current.label}</span>
          {list.length > 1 && <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{list.length}</span>}
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-1">
        <div className="px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">Directions</div>
        {blocked && <div className="px-2 pb-1.5 text-2xs text-muted-foreground">{blocked}</div>}
        <div className="max-h-72 overflow-y-auto">
          {list.map((d) =>
            editing === d.name ? (
              <NameInput
                key={d.name}
                initial={d.label}
                onDone={(name) => { setEditing(null); if (name && name !== d.label) void quiet("Couldn't rename", () => dir.rename(d.name, name)); }}
              />
            ) : (
              <DropdownMenuItem
                key={d.name}
                disabled={!d.current && !!blocked}
                onSelect={(e) => {
                  if (confirm === d.name) { e.preventDefault(); return; }
                  if (!d.current) void run(() => switchDirection(d, unsaved));
                }}
                className="group items-start gap-2 py-1.5"
              >
                <Check className={cn("mt-0.5 size-3.5 shrink-0", d.current ? "opacity-100" : "opacity-0")} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-ui">{d.label}</div>
                  <div className="truncate text-2xs text-muted-foreground">
                    {versionTitle({ n: 0, label: d.tip.subject, sha: d.tip.sha }, cps)} · {ago(d.tip.time)}
                  </div>
                </div>
                {confirm === d.name ? (
                  <span className="flex shrink-0 items-center gap-1 self-center">
                    <button type="button"
                      className="rounded px-1.5 py-0.5 text-2xs text-destructive hover:bg-destructive/10"
                      onClick={(e) => { e.stopPropagation(); setConfirm(null); void quiet("Couldn't remove it", () => dir.remove(d.name)); }}
                    >
                      Remove
                    </button>
                    <button type="button" className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-accent" onClick={(e) => { e.stopPropagation(); setConfirm(null); }}>
                      Cancel
                    </button>
                  </span>
                ) : !d.main && (
                  <span className="flex shrink-0 items-center gap-0.5 self-center opacity-0 group-hover:opacity-100 group-focus:opacity-100">
                    <button type="button"
                      aria-label={`Rename ${d.label}`}
                      className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setEditing(d.name); }}
                    >
                      <Pencil className="size-3" />
                    </button>
                    {!d.current && (
                      <button type="button"
                        aria-label={`Remove ${d.label}`}
                        className="rounded p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConfirm(d.name); }}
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
        {(list.length > 1 || !current.main) && <DropdownMenuSeparator />}
        {!current.main && (
          <DropdownMenuItem disabled={!!blocked} onSelect={() => void run(() => keepDirection(current, unsaved))} className="gap-2 text-ui">
            <Star className="size-3.5" /> Keep this one
          </DropdownMenuItem>
        )}
        {list.length > 1 && (
          <DropdownMenuItem
            onSelect={() => onCompare((list.find((d) => !d.current) ?? list[0]!).name, current.name)}
            className="gap-2 text-ui"
          >
            <Columns2 className="size-3.5" /> Compare
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
