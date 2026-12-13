// The History panel: every turn that changed files, newest first, with a thumbnail of the
// preview. A row shows that version in the preview (no files change); the banner over the right
// pane restores it. Checkpoints are git commits (src/ui/history.ts) plus what the panel shows
// of them (src/ui/checkpoints.ts).
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { History, ImageOff, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getState, restoreVersion, useFactory, viewVersion } from "@/ui/factory";
import { readFile } from "@/linux";
import { checkpointTitle, setHistoryOpen, useCheckpoints, useHistoryOpen } from "@/ui/checkpoints";
import { ago, type Checkpoint } from "@/ui/checkpointList";
import { cn } from "@/ui/utils";

const DiffView = lazy(() => import("./DiffView"));

type Row = { n: number; sha: string; title: string; at: number; cp?: Checkpoint; latest: boolean };

/** The project's commits as the panel's rows, newest first. */
function useRows(): Row[] {
  const versions = useFactory((s) => s.versions);
  const cps = useCheckpoints();
  return useMemo(() => {
    const by = new Map(cps.map((c) => [c.sha, c]));
    const git = versions.filter((v) => v.sha);
    return git.map((v, i) => {
      const cp = by.get(v.sha!);
      return { n: v.n, sha: v.sha!, title: cp?.title ?? (v.label === "Start" ? "Starter app" : v.label), at: cp?.at ?? v.time ?? 0, cp, latest: i === git.length - 1 };
    }).reverse();
  }, [versions, cps]);
}

/** The title a commit shows under, for the banner and the chat's Restore to here. */
function titleOf(sha: string): string {
  const v = getState().versions.find((x) => x.sha === sha);
  return checkpointTitle(sha) ?? (v?.label === "Start" ? "Starter app" : v?.label) ?? sha.slice(0, 7);
}

/** Restores a version, with a toast that can undo it (the restore is a commit of its own). */
export async function restoreCheckpoint(sha: string, title = titleOf(sha)) {
  const s = getState();
  if (s.busy) return;
  const before = [...s.versions].reverse().find((v) => v.sha);
  const ok = await restoreVersion(sha, title).catch((e) => { toast.error("Couldn't restore", { description: (e as Error).message }); return null; });
  if (!ok) return;
  toast(`Restored ${title}`, before?.sha && before.sha !== sha ? { action: { label: "Undo", onClick: () => void restoreCheckpoint(before.sha!) } } : undefined);
}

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
  const rows = useRows();
  const viewing = useFactory((s) => s.viewing);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("[role=dialog]")) setHistoryOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  if (!open) return null;
  const pick = (r: Row) => { void viewVersion(r.latest ? null : r.n); onView?.(); };
  return (
    <section aria-label="History" className="absolute inset-0 z-20 flex flex-col bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-2 pl-3.5">
        <h2 className="flex-1 text-[13px] font-medium">History</h2>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" onClick={() => setHistoryOpen(false)} aria-label="Close history">
          <X className="size-3.5" />
        </Button>
      </div>
      {rows.length <= 1 ? (
        <div className="grid flex-1 place-items-center px-6 text-center text-[13px] text-muted-foreground">Your changes show up here after the first edit.</div>
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {rows.map((r, i) => {
            const on = viewing === null ? r.latest : viewing === r.n;
            return (
              <li key={r.sha} className="relative pl-4">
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
                    <span className="line-clamp-2 text-[13px] leading-snug font-medium">{r.title}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground tabular-nums">
                      <span>{r.latest ? "Latest" : r.at ? ago(r.at) : ""}</span>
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

function Thumb({ src }: { src?: string }) {
  return (
    <span className="grid aspect-[4/3] w-20 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted">
      {src ? <img src={src} alt="" className="size-full object-cover object-top" loading="lazy" decoding="async" /> : <ImageOff className="size-4 text-muted-foreground/50" />}
    </span>
  );
}

/** Over the right pane while an older version shows: what it is, Restore, Compare, Back to latest. */
export function ViewingBanner() {
  const viewing = useFactory((s) => s.viewing);
  const busy = useFactory((s) => s.busy);
  const v = useFactory((s) => s.versions.find((x) => x.n === s.viewing));
  const cps = useCheckpoints();
  const [comparing, setComparing] = useState(false);
  const [working, setWorking] = useState(false);
  if (viewing === null || !v) return null;
  const title = (v.sha && cps.find((c) => c.sha === v.sha)?.title) || (v.label === "Start" ? "Starter app" : v.label);
  const restore = async () => {
    if (!v.sha) return;
    setWorking(true);
    try { await restoreCheckpoint(v.sha, title); } finally { setWorking(false); }
  };
  return (
    <div role="status" className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 border-b bg-muted/50 px-3 py-1 text-[12.5px]">
      <span className="min-w-0 flex-1 truncate">Viewing <span className="font-medium">{title}</span></span>
      {v.sha && (
        <>
          <Button variant="ghost" size="xs" onClick={() => setComparing(true)}>Compare</Button>
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A span keeps the tooltip working on a disabled button. */}
              <span><Button variant="outline" size="xs" disabled={busy || working} onClick={() => void restore()}>Restore</Button></span>
            </TooltipTrigger>
            {busy && <TooltipContent>Wait for the agent to finish</TooltipContent>}
          </Tooltip>
        </>
      )}
      <Button variant="ghost" size="xs" onClick={() => void viewVersion(null)}>Back to latest</Button>
      {v.sha && <Compare sha={v.sha} title={title} open={comparing} onOpenChange={setComparing} />}
    </div>
  );
}

type Changed = { path: string; added: number; removed: number };

/** The files that differ between a version and the live project, and one file's diff (the Versions panel's DiffView). */
function Compare({ sha, title, open, onOpenChange }: { sha: string; title: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [files, setFiles] = useState<Changed[] | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [sides, setSides] = useState<{ path: string; before: string | null; after: string | null } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setFiles(null); setPath(null);
    void import("@/ui/history").then((h) => h.changedSince(sha)).then((f) => { if (live) { setFiles(f); setPath(f[0]?.path ?? null); } }).catch(() => live && setFiles([]));
    return () => { live = false; };
  }, [open, sha]);
  useEffect(() => {
    if (!open || !path) return;
    let live = true;
    setSides(null);
    void Promise.all([import("@/ui/history").then((h) => h.filesAt(sha)), readFile(path)])
      .then(([then, now]) => live && setSides({ path, before: then.get(path) ?? null, after: now }))
      .catch(() => live && setSides({ path, before: null, after: null }));
    return () => { live = false; };
  }, [open, sha, path]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(42rem,calc(100dvh-2rem))] sm:max-w-5xl">
        <DialogHeader><DialogTitle>Changes since {title}</DialogTitle></DialogHeader>
        <DialogBody className="grid min-h-0 grid-rows-[auto_1fr] gap-3 space-y-0 overflow-hidden md:grid-cols-[14rem_1fr] md:grid-rows-1">
          {files === null ? (
            <p className="text-[13px] text-muted-foreground">Loading…</p>
          ) : !files.length ? (
            <p className="text-[13px] text-muted-foreground">No differences.</p>
          ) : (
            <>
              <ul className="max-h-40 overflow-y-auto text-[12.5px] md:max-h-none">
                {files.map((f) => (
                  <li key={f.path}>
                    <button type="button" onClick={() => setPath(f.path)} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1 text-left", path === f.path ? "bg-accent" : "hover:bg-accent/60")}>
                      <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{f.path}</span>
                      <span className="shrink-0 tabular-nums text-ok">+{f.added}</span>
                      <span className="shrink-0 tabular-nums text-destructive">−{f.removed}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="min-h-0 min-w-0 overflow-hidden rounded-md border">
                {sides && sides.path === path && (
                  <Suspense fallback={null}>
                    <DiffView id={sha} path={sides.path} before={sides.before ?? ""} after={sides.after ?? ""} oneSide={sides.before === null || sides.after === null} />
                  </Suspense>
                )}
              </div>
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
