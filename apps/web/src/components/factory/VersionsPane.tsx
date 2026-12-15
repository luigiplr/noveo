// The Editor tab's Versions view: the compare side of the History panel (HistoryPanel.tsx). It
// lists the same versions (useHistoryRows) and follows the same pick, the version being viewed,
// so picking one here marks it in History and the other way round. A version shows the files it
// changed, or with Since then what differs between it and now; a file shows its diff. Restoring
// is the banner's, as everywhere. Git's own words (commit, sha, HEAD) stay out of the copy.
// Above the list, the direction picker (DirectionsMenu): the versions listed are the current
// direction's, a version can start another one, and Compare puts two directions side by side.
import { lazy, Suspense, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import ArrowRight from "lucide-react/icons/arrow-right";
import ChevronRight from "lucide-react/icons/chevron-right";
import Save from "lucide-react/icons/save";
import Split from "lucide-react/icons/split";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Change } from "@/gitHistory";
import { readFile } from "@/linux";
import { liveFiles, saveVersion, useFactory, versionFiles, viewVersion } from "@/ui/factory";
import { setCompare, useCompare, useHistoryRows } from "@/ui/checkpoints";
import { mapChanges, type HistoryRow } from "@/ui/historyRows";
import { useDirections } from "@/ui/directions";
import { cn } from "@/ui/utils";
import { Thumb, whenOf } from "./HistoryPanel";
import { Empty as EmptyBox, EmptyDescription } from "@/components/ui/empty";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { DirectionsMenu, switchDirection, tryAnotherWay, useSwitchBlock } from "./DirectionsMenu";

const DiffView = lazy(() => import("./DiffView"));

type Sides = { before: string | null; after: string | null };
/** A pick's files and how to read one file's two sides. */
type Loaded = { key: string; changes: Change[]; sides: (path: string) => Promise<Sides> };

/** The edits not yet in a version: a pick of its own, above the versions. */
const PENDING = "pending";

/** What a pick shows: a version's own changes, or (`since`) what differs between it and now. */
async function load(row: HistoryRow | null, since: boolean, key: string): Promise<Loaded> {
  const h = await import("@/ui/history");
  if (!row) return { key, changes: await h.changesIn(null), sides: (p) => h.sidesOf(null, p) };
  if (row.sha && !since) return { key, changes: await h.changesIn(row.sha), sides: (p) => h.sidesOf(row.sha!, p) };
  if (row.sha) {
    const changes = await h.changesSince(row.sha);
    const then = await versionFiles(row.n);
    return { key, changes, sides: async (p) => ({ before: then.get(p) ?? null, after: await readFile(p) }) };
  }
  // A version saved before git: its files against the version before it, or against the disk.
  const then = await versionFiles(row.n);
  const other = since ? await liveFiles() : row.n > 1 ? await versionFiles(row.n - 1) : new Map<string, string>();
  const [before, after] = since ? [then, other] : [other, then];
  return { key, changes: mapChanges(before, after), sides: async (p) => ({ before: before.get(p) ?? null, after: after.get(p) ?? null }) };
}

const base = (p: string) => p.split("/").pop() ?? p;
const dir = (p: string) => p.split("/").slice(0, -1).join("/");

/** `unsaved`: edits in the Files tab not saved yet; a switch of direction waits for them. */
export function VersionsPane({ active, switcher, unsaved = 0 }: { active: boolean; switcher: ReactNode; unsaved?: number }) {
  const rows = useHistoryRows();
  const all = useFactory((s) => s.versions);
  const filesRev = useFactory((s) => s.filesRev);
  const viewing = useFactory((s) => s.viewing);
  const busy = useFactory((s) => s.busy);
  const compare = useCompare();

  const [pending, setPending] = useState<Change[]>([]);
  // On the latest version, whether the unsaved edits are picked (they are, when there are any).
  const [onPending, setOnPending] = useState(true);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [sides, setSides] = useState<(Sides & { key: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  // Two directions side by side, by name: the right pane shows what differs between their newest versions.
  const [cmp, setCmp] = useState<{ a: string; b: string } | null>(null);
  const blocked = useSwitchBlock();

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

  // The pick is the version being viewed, else the latest one (or the unsaved edits on it).
  const row = viewing === null ? (onPending && pending.length ? null : rows[0] ?? null) : rows.find((r) => r.n === viewing) ?? null;
  const since = compare && !!row && !row.latest;
  const pickKey = row ? `${row.ref}:${since ? "since" : "own"}` : PENDING;
  const pendingKey = row ? "" : pending.map((c) => `${c.path}${c.added}/${c.removed}`).join(",");

  // The pick's files; its first text file opens. Again when the pick changes, and as files change
  // while it is compared with now.
  const sinceRev = since && filesRev;
  const loadPick = useEffectEvent(() => {
    if (!active || (!row && !pending.length)) return;
    let live = true;
    void load(row, since, pickKey)
      .then((l) => {
        if (!live) return;
        setLoaded(l);
        setFile((f) => (f && l.changes.some((x) => x.path === f) ? f : l.changes.find((x) => !x.binary)?.path ?? l.changes[0]?.path ?? null));
      })
      .catch(() => live && setLoaded({ key: pickKey, changes: [], sides: async () => ({ before: null, after: null }) }));
    return () => { live = false; };
  });
  useEffect(() => loadPick(), [active, pickKey, pendingKey, sinceRev]);

  const changes = loaded?.key === pickKey ? loaded.changes : null;
  const change = changes?.find((c) => c.path === file);
  const sideKey = changes && file ? `${pickKey}:${pendingKey}:${file}` : null;
  useEffect(() => {
    if (!sideKey || !loaded || !file || change?.binary) return;
    let live = true;
    void loaded.sides(file)
      .then((s) => live && setSides({ key: sideKey, ...s }))
      .catch(() => live && setSides({ key: sideKey, before: null, after: null }));
    return () => { live = false; };
  }, [sideKey, loaded, file, change?.binary]);

  function pick(r: HistoryRow | null) {
    setCmp(null);
    setOnPending(!r);
    void viewVersion(!r || r.latest ? null : r.n);
  }

  async function save() {
    setSaving(true);
    try {
      await saveVersion("Edited by hand");
      setOnPending(false);
      toast.success("Saved as a new version");
    } catch (e) {
      toast.error("Couldn't save a version", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const fileList = changes && <FileList changes={changes} file={file} onPick={setFile} />;
  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-56 shrink-0 flex-col border-r">
        <div className="flex h-8 items-center pr-1.5 pl-2">{switcher}</div>
        <div className="px-1.5 pb-1"><DirectionsMenu unsaved={unsaved} onCompare={(a, b) => setCmp({ a, b })} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {pending.length > 0 && (
            <VersionRow on={!row} onClick={() => pick(null)} title="Unsaved changes" sub={`${pending.length} file${pending.length === 1 ? "" : "s"}`} dot>
              {!row && fileList}
            </VersionRow>
          )}
          {rows.map((r) => (
            <VersionRow key={r.ref} on={row?.ref === r.ref} onClick={() => pick(r)} title={r.title} sub={whenOf(r)} thumb={r.cp?.thumb}>
              {row?.ref === r.ref && fileList}
            </VersionRow>
          ))}
          {!rows.length && !pending.length && <p className="px-3 py-4 text-xs text-muted-foreground">Versions show up here as you build.</p>}
        </div>
      </div>

      {cmp ? (
        <CompareView {...cmp} unsaved={unsaved} onChange={setCmp} onClose={() => setCmp(null)} />
      ) : (
      <div className="flex min-w-0 flex-1 flex-col">
        {(row || pending.length > 0) && (
          <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
            <div className="min-w-0 flex-1">
              <div className="truncate text-ui font-medium">{row ? row.title : "Unsaved changes"}</div>
              <div className="truncate text-2xs text-muted-foreground">{row ? whenOf(row) : "Since the last version"}</div>
            </div>
            {row && !row.latest && (
              <Segmented
                size="sm"
                aria-label="Compare"
                className="shrink-0"
                value={since ? "since" : "changed"}
                onValueChange={(v) => setCompare(v === "since")}
                options={[{ value: "changed", label: "What changed" }, { value: "since", label: "Since then" }]}
              />
            )}
            {row?.sha && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                    aria-label="Try another way from here"
                    onClick={() => (blocked ? toast(blocked) : void tryAnotherWay(row.sha!, unsaved))}
                  >
                    <Split className="size-3.5" /> <span className="hidden xl:inline">Try another way from here</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Try another way from here</TooltipContent>
              </Tooltip>
            )}
            {!row && (
              <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" disabled={saving || busy} onClick={() => void save()}>
                {saving ? <Spinner /> : <Save className="size-3.5" />} Save version
              </Button>
            )}
          </div>
        )}
        <div className="relative min-h-0 flex-1 bg-term">
          {!row && !pending.length ? (
            <Empty>No versions yet.</Empty>
          ) : changes === null ? (
            <Empty><Spinner /> Loading</Empty>
          ) : !changes.length ? (
            <Empty>{since ? "Nothing has changed since." : "No file changes in this version."}</Empty>
          ) : change?.binary ? (
            <Empty>{base(change.path)} can't be shown as text.</Empty>
          ) : sides && sides.key === sideKey && file ? (
            <div className="flex h-full flex-col">
              <div className="flex h-8 shrink-0 items-center gap-2 border-b px-4 text-xs">
                <span className="min-w-0 truncate font-mono text-2xs">
                  {dir(file) && <span className="text-muted-foreground">{dir(file)}/</span>}
                  <span className="text-foreground">{base(file)}</span>
                </span>
                {change?.status === "added" && <span className="shrink-0 rounded bg-ok/15 px-1.5 text-2xs text-ok">New</span>}
                {change?.status === "removed" && <span className="shrink-0 rounded bg-destructive/10 px-1.5 text-2xs text-destructive">Removed</span>}
                <span className="ml-auto flex shrink-0 gap-1.5 font-mono text-2xs tabular-nums">
                  {!!change?.added && <span className="text-ok">+{change.added}</span>}
                  {!!change?.removed && <span className="text-destructive">−{change.removed}</span>}
                </span>
              </div>
              <div className="relative min-h-0 flex-1">
                <Suspense fallback={<Empty><Spinner /> Loading</Empty>}>
                  <DiffView id={pickKey} path={file} before={sides.before ?? ""} after={sides.after ?? ""} oneSide={change?.status !== "changed"} />
                </Suspense>
              </div>
            </div>
          ) : (
            <Empty><Spinner /> Loading</Empty>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

function VersionRow({ on, onClick, title, sub, thumb, dot, children }: {
  on: boolean; onClick: () => void; title: string; sub: string; thumb?: string; dot?: boolean; children?: ReactNode;
}) {
  return (
    <div className={cn(on && "bg-accent/50")}>
      <button type="button" onClick={onClick} aria-current={on || undefined} className={cn("flex w-full items-center gap-1.5 py-1.5 pr-2 pl-2 text-left hover:bg-accent", on ? "text-foreground" : "text-muted-foreground")}>
        <ChevronRight className={cn("size-3 shrink-0 transition-transform", on && "rotate-90")} />
        {!dot && <Thumb src={thumb} className="w-9 rounded [&_svg]:size-3" />}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-xs">
            {dot && <StatusDot tone="warn" />}
            <span className={cn("truncate", on && "font-medium")}>{title}</span>
          </span>
          <span className="block truncate text-2xs text-muted-foreground">{sub}</span>
        </span>
      </button>
      {children}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <EmptyBox className="h-full"><EmptyDescription className="flex items-center gap-2">{children}</EmptyDescription></EmptyBox>;
}

function FileList({ changes, file, onPick }: { changes: Change[]; file: string | null; onPick: (p: string) => void }) {
  return (
    <div className="pb-1">
      {changes.map((c) => (
        <button type="button"
          key={c.path}
          title={c.path}
          onClick={() => onPick(c.path)}
          className={cn("flex w-full items-center gap-1.5 py-[3px] pr-2 pl-[26px] text-left text-xs hover:bg-accent", file === c.path ? "bg-accent text-foreground" : "text-muted-foreground")}
        >
          <span className={cn("min-w-0 truncate", c.status === "removed" && "line-through decoration-muted-foreground/60")}>{base(c.path)}</span>
          {dir(c.path) && <span className="min-w-0 shrink truncate text-2xs text-muted-foreground/60">{dir(c.path)}</span>}
          <span className="ml-auto flex shrink-0 gap-1 font-mono text-2xs tabular-nums">
            {c.added > 0 && <span className="text-ok">+{c.added}</span>}
            {c.removed > 0 && <span className="text-destructive">−{c.removed}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Two directions' newest versions side by side: the files that differ, and one file's diff. */
function CompareView({ a, b, unsaved, onChange, onClose }: {
  a: string; b: string; unsaved: number; onChange: (next: { a: string; b: string }) => void; onClose: () => void;
}) {
  const list = useDirections();
  const da = list.find((d) => d.name === a), db = list.find((d) => d.name === b);
  const key = da && db ? `${da.tip.sha}:${db.tip.sha}` : null;
  const [changes, setChanges] = useState<{ key: string; list: Change[] } | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [sides, setSides] = useState<(Sides & { key: string }) | null>(null);

  // A direction removed meanwhile ends the comparison.
  const close = useEffectEvent(() => onClose());
  useEffect(() => { if (list.length && !key) close(); }, [list, key]);

  useEffect(() => {
    if (!key) return;
    let live = true;
    void import("@/ui/history")
      .then((h) => h.compareDirections(a, b))
      .then((c) => {
        if (!live) return;
        setChanges({ key, list: c });
        setFile((f) => (f && c.some((x) => x.path === f) ? f : c.find((x) => !x.binary)?.path ?? c[0]?.path ?? null));
      })
      .catch(() => live && setChanges({ key, list: [] }));
    return () => { live = false; };
  }, [key, a, b]);

  const shown = changes?.key === key ? changes.list : null;
  const change = shown?.find((c) => c.path === file);
  const sideKey = key && file ? `${key}:${file}` : null;
  useEffect(() => {
    if (!sideKey || !file || change?.binary) return;
    let live = true;
    void import("@/ui/history")
      .then((h) => h.sidesBetween(a, b, file))
      .then((s) => live && setSides({ key: sideKey, ...s }))
      .catch(() => live && setSides({ key: sideKey, before: null, after: null }));
    return () => { live = false; };
  }, [sideKey, file, a, b, change?.binary]);

  const pickSide = (side: "a" | "b") => (
    <Select value={side === "a" ? a : b} onValueChange={(v) => onChange(side === "a" ? { a: v, b } : { a, b: v })}>
      <SelectTrigger size="sm" className="h-7 max-w-40 min-w-0 gap-1.5 px-2 text-xs shadow-none" aria-label={side === "a" ? "First direction" : "Second direction"}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {list.map((d) => <SelectItem key={d.name} value={d.name} className="text-ui">{d.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
  const other = [db, da].find((d) => d && !d.current);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1.5 border-b px-4">
        {pickSide("a")}
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
        {pickSide("b")}
        <span className="flex-1" />
        {other && (
          <Button size="sm" variant="outline" className="h-7 min-w-0 gap-1.5 px-2.5 text-xs" onClick={() => void switchDirection(other, unsaved)}>
            <span className="truncate">Switch to {other.label}</span>
          </Button>
        )}
        <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="size-3.5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        {shown && shown.length > 0 && (
          <div className="w-52 shrink-0 overflow-y-auto border-r pt-1">
            <FileList changes={shown} file={file} onPick={setFile} />
          </div>
        )}
        <div className="relative min-w-0 flex-1 bg-term">
          {a === b ? (
            <Empty>Pick two different directions.</Empty>
          ) : shown === null ? (
            <Empty><Spinner /> Loading</Empty>
          ) : !shown.length ? (
            <Empty>Both have the same files.</Empty>
          ) : change?.binary ? (
            <Empty>{base(change.path)} can't be shown as text.</Empty>
          ) : sides && sides.key === sideKey && file ? (
            <Suspense fallback={<Empty><Spinner /> Loading</Empty>}>
              <DiffView id={`compare-${key}`} path={file} before={sides.before ?? ""} after={sides.after ?? ""} oneSide={change?.status !== "changed"} />
            </Suspense>
          ) : (
            <Empty><Spinner /> Loading</Empty>
          )}
        </div>
      </div>
    </div>
  );
}
