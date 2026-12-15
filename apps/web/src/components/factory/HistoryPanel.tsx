// The History panel: every version of the project, newest first, with a thumbnail of the
// preview. A row shows that version (no files change); the banner over the right pane restores
// it or opens it in the Editor's Versions view (VersionsPane), which shows its files and diffs.
// Both read one list (useHistoryRows, src/ui/historyRows.ts) and one pick: the version viewed.
import { useEffect, useState } from "react";
import History from "lucide-react/icons/rotate-ccw-clock";
import ImageOff from "lucide-react/icons/image-off";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getState, restoreVersion, useFactory, viewVersion } from "@/ui/factory";
import { openVersions, setCompare, setHistoryOpen, useHistoryOpen, useHistoryRows, versionTitleOf } from "@/ui/checkpoints";
import { ago } from "@/ui/checkpointList";
import type { HistoryRow } from "@/ui/historyRows";
import { cn } from "@/ui/utils";

/** The one restore: a commit, or a version saved before git (by number), with a toast that can undo it. */
export async function restoreCheckpoint(ref: string | number, title = versionTitleOf(ref)) {
  const s = getState();
  if (s.busy) return;
  const before = s.versions.at(-1);
  const back = before && (before.sha ?? before.n);
  const ok = await restoreVersion(ref, title).catch((e) => { toast.error("Couldn't restore", { description: (e as Error).message }); return null; });
  if (!ok) return;
  toast.success(`Restored ${title}`, back !== undefined && back !== ref ? { action: { label: "Undo", onClick: () => void restoreCheckpoint(back) } } : undefined);
}

/** When a version was made, in the list's words. */
export const whenOf = (r: HistoryRow) => (r.latest ? "Latest" : r.at ? ago(r.at) : "Earlier");

/** The clock button that opens the panel. */
export function HistoryButton({ className }: { className?: string }) {
  const open = useHistoryOpen();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("size-7 shrink-0 text-muted-foreground hover:text-foreground", open && "bg-accent text-foreground", className)} onClick={() => setHistoryOpen(!open)} aria-label="History" aria-pressed={open}>
          <History className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>History</TooltipContent>
    </Tooltip>
  );
}

/** The panel, over the pane it sits in. `onView` runs after a row is picked (a phone shows the preview then). */
export function HistoryPanel({ onView }: { onView?: () => void }) {
  const open = useHistoryOpen();
  const rows = useHistoryRows();
  const viewing = useFactory((s) => s.viewing);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog]")) setHistoryOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  const pick = (r: HistoryRow) => { setCompare(false); void viewVersion(r.latest ? null : r.n); onView?.(); };
  return (
    <section aria-label="History" className="absolute inset-0 z-20 flex flex-col bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-2 pl-3.5">
        <h2 className="flex-1 text-ui font-medium">History</h2>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" onClick={() => setHistoryOpen(false)} aria-label="Close history">
          <X className="size-3.5" />
        </Button>
      </div>
      {rows.length <= 1 ? (
        <div className="grid flex-1 place-items-center px-6 text-center text-ui text-muted-foreground">Your changes show up here after the first edit.</div>
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {rows.map((r, i) => {
            const on = viewing === null ? r.latest : viewing === r.n;
            return (
              <li key={r.ref} className="relative pl-4">
                {/* The timeline: a line through the dots, from the newest down. */}
                <span aria-hidden className={cn("absolute top-0 bottom-0 left-[7px] w-px bg-border", i === 0 && "top-6", i === rows.length - 1 && "bottom-auto h-6")} />
                <span aria-hidden className={cn("absolute top-[21px] left-[4px] size-[7px] rounded-full ring-2 ring-background", on ? "bg-foreground" : "bg-muted-foreground/40")} />
                <button
                  type="button"
                  onClick={() => pick(r)}
                  aria-current={on || undefined}
                  className={cn("flex w-full items-start gap-3 rounded-lg p-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50", on ? "bg-accent" : "hover:bg-accent/60")}
                >
                  <Thumb src={r.cp?.thumb} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-ui leading-snug font-medium">{r.title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-2xs text-muted-foreground tabular-nums">
                      <span>{whenOf(r)}</span>
                      {r.cp && r.cp.files > 0 && (
                        <span>
                          {r.cp.files} file{r.cp.files === 1 ? "" : "s"} <span className="text-ok">+{r.cp.added}</span> <span className="text-destructive">−{r.cp.removed}</span>
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** Over the right pane while an older version shows: what it is, Compare, Restore, Back to latest. */
export function ViewingBanner() {
  const viewing = useFactory((s) => s.viewing);
  const busy = useFactory((s) => s.busy);
  const row = useHistoryRows().find((r) => r.n === viewing);
  const [working, setWorking] = useState(false);
  if (viewing === null || !row) return null;
  const restore = async () => {
    setWorking(true);
    try { await restoreCheckpoint(row.ref, row.title); } finally { setWorking(false); }
  };
  return (
    <div role="status" className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 border-b bg-muted/50 px-3 py-1 text-xs">
      <span className="min-w-0 flex-1 truncate">Viewing <span className="font-medium">{row.title}</span></span>
      <Button variant="ghost" size="xs" onClick={() => openVersions(true)}>Compare</Button>
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A span keeps the tooltip working on a disabled button. */}
          <span><Button variant="outline" size="xs" disabled={busy || working} onClick={() => void restore()}>Restore</Button></span>
        </TooltipTrigger>
        {busy && <TooltipContent>Wait for the agent to finish</TooltipContent>}
      </Tooltip>
      <Button variant="ghost" size="xs" onClick={() => void viewVersion(null)}>Back to latest</Button>
    </div>
  );
}

/** A version's thumbnail, or a placeholder when none was taken. */
export function Thumb({ src, className }: { src?: string; className?: string }) {
  return (
    <span className={cn("grid aspect-[4/3] w-20 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted", className)}>
      {src ? <img src={src} alt="" className="size-full object-cover object-top" loading="lazy" decoding="async" /> : <ImageOff className="size-4 text-muted-foreground/50" />}
    </span>
  );
}
