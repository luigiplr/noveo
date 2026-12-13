// The Editor tab's Versions view: the project's history (src/ui/history.ts, git underneath) in
// words a visitor knows. Every agent turn is a version; picking one lists the files it changed,
// and a file shows its diff. A version can be previewed, or the project taken back to it.
// Git's own words (commit, sha, HEAD) stay out of the copy.
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Eye, Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Change } from "@/gitHistory";
import { restoreVersion, saveVersion, useFactory, viewVersion } from "@/ui/factory";
import { cn } from "@/ui/utils";

const DiffView = lazy(() => import("./DiffView"));

/** The panel's pick: a version (its sha) or the edits since the last one. */
const PENDING = "pending";
type Pick = string;

type Row = { n: number; label: string; sha: string; time: number };

// The browser's own wording for "5 minutes ago", in the visitor's language.
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto", style: "short" });
function ago(ms: number) {
  const s = Math.round((ms - Date.now()) / 1000);
  if (s > -45) return rtf.format(0, "second");
  if (s > -3600) return rtf.format(Math.round(s / 60), "minute");
  if (s > -86400) return rtf.format(Math.round(s / 3600), "hour");
  if (s > -7 * 86400) return rtf.format(Math.round(s / 86400), "day");
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** A version's summary without git in it: history.ts and factory.ts write a few of their own. */
function labelOf(label: string, rows: Row[]): string {
  const num = (short: string) => rows.find((r) => r.sha.startsWith(short))?.n;
  let m = label.match(/^Restore ([0-9a-f]{7,}): /);
  if (m) return num(m[1]) ? `Back to version ${num(m[1])}` : "Went back to an earlier version";
  m = label.match(/^Before restoring ([0-9a-f]{7,})/);
  if (m) return "Before going back";
  if (label === "Start" || label === "starter app") return "Starting point";
  return label;
}

const base = (p: string) => p.split("/").pop() ?? p;
const dir = (p: string) => p.split("/").slice(0, -1).join("/");

export function VersionsPane({ active, switcher }: { active: boolean; switcher: ReactNode }) {
  const all = useFactory((s) => s.versions);
  const filesRev = useFactory((s) => s.filesRev);
  const viewing = useFactory((s) => s.viewing);
  const busy = useFactory((s) => s.busy);
  const rows = useMemo(() => all.filter((v): v is Row => !!v.sha && v.time !== undefined).reverse(), [all]);
  const latest = rows[0]?.sha;

  const [pending, setPending] = useState<Change[]>([]);
  const [pick, setPick] = useState<Pick | null>(null);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [sides, setSides] = useState<{ key: string; before: string; after: string } | null>(null);
  const [working, setWorking] = useState<"save" | "restore" | null>(null);
  const [confirm, setConfirm] = useState(false);

  // Edits not yet in a version: after every write, when a turn ends, and on opening the panel.
  useEffect(() => {
    if (!active) return;
    let live = true;
    // Writes come in bursts during a turn: one look once they settle.
    const t = setTimeout(() => {
      void import("@/ui/history").then((h) => h.changesIn(null)).then((c) => { if (live) setPending(c); }).catch(() => {});
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [active, filesRev, all, busy]);

  // The first pick: unsaved edits if there are any, else the newest version.
  const picked = pick ?? (pending.length ? PENDING : latest ?? null);
  useEffect(() => { setConfirm(false); }, [picked]);

  // The picked version's files; its first file opens.
  useEffect(() => {
    if (!active || !picked) return;
    let live = true;
    void import("@/ui/history")
      .then((h) => (picked === PENDING ? Promise.resolve(pending) : h.changesIn(picked)))
      .then((c) => {
        if (!live) return;
        setChanges(c);
        setFile((f) => (f && c.some((x) => x.path === f) ? f : c.find((x) => !x.binary)?.path ?? c[0]?.path ?? null));
      })
      .catch(() => live && setChanges([]));
    return () => { live = false; };
  }, [active, picked, picked === PENDING ? pending : null]);

  // The open file's two sides.
  const key = picked && file ? `${picked}:${file}` : null;
  const change = changes?.find((c) => c.path === file);
  useEffect(() => {
    if (!key || !picked || !file || change?.binary) return;
    let live = true;
    void import("@/ui/history")
      .then((h) => h.sidesOf(picked === PENDING ? null : picked, file))
      .then((s) => live && setSides({ key, before: s.before ?? "", after: s.after ?? "" }))
      .catch(() => live && setSides({ key, before: "", after: "" }));
    return () => { live = false; };
  }, [key, change?.binary, picked === PENDING ? pending : null]);

  const row = rows.find((r) => r.sha === picked);

  async function save() {
    setWorking("save");
    try {
      await saveVersion("Edited by hand");
      setPick(null);
      toast("Saved as a new version");
    } catch (e) {
      toast.error("Couldn't save a version", { description: (e as Error).message });
    } finally {
      setWorking(null);
    }
  }

  async function goBack(r: Row) {
    setWorking("restore");
    setConfirm(false);
    try {
      await restoreVersion(r.sha);
      setPick(null);
      toast(`Back to version ${r.n}`, { description: "What you had before is kept as a version too." });
    } catch (e) {
      toast.error("Couldn't go back", { description: (e as Error).message });
    } finally {
      setWorking(null);
    }
  }

  function preview(r: Row) {
    void viewVersion(r.sha === latest && !pending.length ? null : r.n);
    window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: "preview" } }));
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-56 shrink-0 flex-col border-r">
        <div className="flex h-8 items-center pr-1.5 pl-2">{switcher}</div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {pending.length > 0 && (
            <VersionRow on={picked === PENDING} onClick={() => setPick(PENDING)} title="Unsaved changes" sub={`${pending.length} file${pending.length === 1 ? "" : "s"}`} dot>
              {picked === PENDING && <FileList changes={pending} file={file} onPick={setFile} />}
            </VersionRow>
          )}
          {rows.map((r) => (
            <VersionRow
              key={r.sha}
              on={picked === r.sha}
              onClick={() => setPick(r.sha)}
              title={`Version ${r.n}`}
              tag={r.sha === latest ? "Latest" : viewing === r.n ? "Previewing" : undefined}
              sub={labelOf(r.label, rows)}
              time={ago(r.time)}
            >
              {picked === r.sha && changes && <FileList changes={changes} file={file} onPick={setFile} />}
            </VersionRow>
          ))}
          {!rows.length && !pending.length && <p className="px-3 py-4 text-xs text-muted-foreground">Versions show up here as you build.</p>}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {viewing !== null && (
          <div className="flex items-center gap-3 border-b bg-agent-soft/60 px-4 py-1.5 text-xs">
            <span className="min-w-0 flex-1 truncate">Previewing version {viewing}</span>
            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => void viewVersion(null)}>Back to latest</Button>
          </div>
        )}
        {picked && (
          <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{row ? `Version ${row.n}` : "Unsaved changes"}</div>
              <div className="truncate text-[11.5px] text-muted-foreground">{row ? `${labelOf(row.label, rows)} · ${ago(row.time)}` : "Edits since the last version"}</div>
            </div>
            {row ? (
              <>
                <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs" onClick={() => preview(row)}>
                  <Eye className="size-3.5" /> Preview
                </Button>
                {(row.sha !== latest || pending.length > 0) && (
                  confirm ? (
                    <>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setConfirm(false)}>Cancel</Button>
                      <Button size="sm" className="h-7 px-2.5 text-xs" disabled={!!working || busy} onClick={() => void goBack(row)}>Go back</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" disabled={!!working || busy} onClick={() => setConfirm(true)}>
                      {working === "restore" ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />} Go back to this
                    </Button>
                  )
                )}
              </>
            ) : (
              <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" disabled={!!working || busy} onClick={() => void save()}>
                {working === "save" ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />} Save version
              </Button>
            )}
          </div>
        )}
        {confirm && row && (
          <div className="border-b bg-warn/10 px-4 py-2 text-xs">
            Your files go back to how they were in version {row.n}. What you have now is kept as a version, so you can undo this.
          </div>
        )}
        <div className="relative min-h-0 flex-1 bg-term">
          {!picked ? (
            <Empty>No versions yet.</Empty>
          ) : changes === null ? (
            <Empty><Loader2 className="size-3.5 animate-spin" /> Loading</Empty>
          ) : !changes.length ? (
            <Empty>No file changes in this version.</Empty>
          ) : change?.binary ? (
            <Empty>{base(change.path)} can't be shown as text.</Empty>
          ) : sides && sides.key === key && file ? (
            <div className="flex h-full flex-col">
              <div className="flex h-8 shrink-0 items-center gap-2 border-b px-4 text-[12px]">
                <span className="min-w-0 truncate font-mono text-[11.5px]">
                  {dir(file) && <span className="text-muted-foreground">{dir(file)}/</span>}
                  <span className="text-foreground">{base(file)}</span>
                </span>
                {change?.status === "added" && <span className="shrink-0 rounded bg-ok/15 px-1.5 text-[10.5px] text-ok">New</span>}
                {change?.status === "removed" && <span className="shrink-0 rounded bg-destructive/10 px-1.5 text-[10.5px] text-destructive">Removed</span>}
                <span className="ml-auto flex shrink-0 gap-1.5 font-mono text-[11px] tabular-nums">
                  {!!change?.added && <span className="text-ok">+{change.added}</span>}
                  {!!change?.removed && <span className="text-destructive">−{change.removed}</span>}
                </span>
              </div>
              <div className="relative min-h-0 flex-1">
                <Suspense fallback={<Empty><Loader2 className="size-3.5 animate-spin" /> Loading</Empty>}>
                  <DiffView id={picked} path={file} before={sides.before} after={sides.after} oneSide={change?.status !== "changed"} />
                </Suspense>
              </div>
            </div>
          ) : (
            <Empty><Loader2 className="size-3.5 animate-spin" /> Loading</Empty>
          )}
        </div>
      </div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="grid h-full place-items-center text-xs text-muted-foreground"><span className="flex items-center gap-2">{children}</span></div>;
}

function VersionRow({ on, onClick, title, tag, sub, time, dot, children }: {
  on: boolean; onClick: () => void; title: string; tag?: string; sub: string; time?: string; dot?: boolean; children?: ReactNode;
}) {
  return (
    <div className={cn(on && "bg-accent/50")}>
      <button onClick={onClick} className={cn("flex w-full items-start gap-1.5 py-1.5 pr-2 pl-2 text-left hover:bg-accent", on ? "text-foreground" : "text-muted-foreground")}>
        <ChevronRight className={cn("mt-[3px] size-3 shrink-0 transition-transform", on && "rotate-90")} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[12.5px]">
            {dot && <span className="size-1.5 shrink-0 rounded-full bg-warn" />}
            <span className={cn("truncate", on && "font-medium")}>{title}</span>
            {tag && <span className="shrink-0 rounded bg-muted px-1 text-[10.5px] text-muted-foreground">{tag}</span>}
            {time && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground/80">{time}</span>}
          </span>
          <span className="block truncate text-[11.5px] text-muted-foreground">{sub}</span>
        </span>
      </button>
      {children}
    </div>
  );
}

function FileList({ changes, file, onPick }: { changes: Change[]; file: string | null; onPick: (p: string) => void }) {
  return (
    <div className="pb-1">
      {changes.map((c) => (
        <button
          key={c.path}
          title={c.path}
          onClick={() => onPick(c.path)}
          className={cn("flex w-full items-center gap-1.5 py-[3px] pr-2 pl-[26px] text-left text-[12px] hover:bg-accent", file === c.path ? "bg-accent text-foreground" : "text-muted-foreground")}
        >
          <span className={cn("min-w-0 truncate", c.status === "removed" && "line-through decoration-muted-foreground/60")}>{base(c.path)}</span>
          {dir(c.path) && <span className="min-w-0 shrink truncate text-[11px] text-muted-foreground/60">{dir(c.path)}</span>}
          <span className="ml-auto flex shrink-0 gap-1 font-mono text-[10.5px] tabular-nums">
            {c.added > 0 && <span className="text-ok">+{c.added}</span>}
            {c.removed > 0 && <span className="text-destructive">−{c.removed}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
