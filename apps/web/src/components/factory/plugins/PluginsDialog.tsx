// The Packages dialog: the hub's gallery (src/plugins/hubIndex.ts) by part kind, reviewed or all,
// with search and the newest listings, and the person's own packages and updates. A card opens
// the package's page in place; Install there opens the permission sheet. Opened from the top
// bar, Settings › Packages and install links (src/plugins/ui.ts).
import { useMemo, useState } from "react";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Blocks from "lucide-react/icons/blocks";
import Check from "lucide-react/icons/check";
import FileText from "lucide-react/icons/file-text";
import LayoutTemplate from "lucide-react/icons/layout-template";
import Palette from "lucide-react/icons/palette";
import Puzzle from "lucide-react/icons/puzzle";
import RefreshCw from "lucide-react/icons/refresh-cw";
import Search from "lucide-react/icons/search";
import Sparkles from "lucide-react/icons/sparkles";
import SquareSlash from "lucide-react/icons/square-slash";
import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Item, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { countOf, KIND_LABEL, partSummary, titleOf } from "@/plugins/describe";
import { queryIndex, recentlyPublished, type IndexEntry } from "@/plugins/hubIndex";
import { KEYWORD, PART_KINDS } from "@/plugins/manifest";
import type { InstalledPlugin } from "@/plugins/store";
import { closePlugins, loadHub, showPluginsView, useHub, useInstalled, usePluginsDialog, type Shelf } from "@/plugins/ui";
import { newerListing } from "@/plugins/updates";
import { cn } from "@/ui/utils";
import { compact, PluginMark } from "./common";
import { PluginPage } from "./PluginPage";

const SHELF_ICON: Record<Shelf, LucideIcon> = {
  all: Sparkles, tools: Puzzle, skills: FileText, commands: SquareSlash, templates: LayoutTemplate, design: Palette, installed: Check, updates: RefreshCw,
};
const SHELF_LABEL = (s: Shelf) => (s === "all" ? "All" : s === "installed" ? "Installed" : s === "updates" ? "Updates" : KIND_LABEL[s].many);
const PAGE = 24;

export function PluginsDialog() {
  const { open, view } = usePluginsDialog();
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) closePlugins(); }}>
      <DialogContent className="flex h-[min(780px,94vh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1040px,94vw)] sm:flex-row">
        <DialogTitle className="sr-only">Plugins</DialogTitle>
        <DialogDescription className="sr-only">Tools, skills, commands, templates and design systems</DialogDescription>
        {open && <Body view={view} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ view }: { view: ReturnType<typeof usePluginsDialog>["view"] }) {
  const { entries, error } = useHub();
  const installed = useInstalled();
  const shelf = view.kind === "gallery" ? view.shelf ?? "all" : "all";
  const setShelf = (s: Shelf) => showPluginsView({ kind: "gallery", shelf: s });
  const updates = (installed ?? []).filter((e) => e.pending || newerListing(e, entries));

  if (view.kind === "package") {
    return <PluginPage spec={view.spec} autoInstall={view.install} entries={entries} installed={installed} onBack={() => showPluginsView({ kind: "gallery", shelf })} />;
  }
  const counts: Partial<Record<Shelf, number>> = { installed: installed?.length ?? 0, updates: updates.length };
  for (const k of PART_KINDS) counts[k] = entries?.filter((e) => e.types.includes(k)).length;
  return (
    <>
      <Rail shelf={shelf} counts={counts} onPick={setShelf} />
      <Gallery shelf={shelf} entries={entries} error={error} installed={installed} updates={updates} onPick={setShelf} />
    </>
  );
}

function Rail({ shelf, counts, onPick }: { shelf: Shelf; counts: Partial<Record<Shelf, number>>; onPick: (s: Shelf) => void }) {
  const tab = (s: Shelf) => {
    const Icon = SHELF_ICON[s];
    const on = shelf === s;
    return (
      <button type="button"
        key={s}
        onClick={() => onPick(s)}
        aria-current={on ? "page" : undefined}
        className={cn(
          "flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-ui outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
          on ? "bg-background text-foreground shadow-xs dark:bg-accent" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{SHELF_LABEL(s)}</span>
        {!!counts[s] && <span className="text-2xs text-muted-foreground tabular-nums">{counts[s]}</span>}
      </button>
    );
  };
  return (
    <aside className="hidden w-52 shrink-0 flex-col border-r bg-surface sm:flex">
      <div className="px-4 pt-5 pb-3 text-ui font-medium">Plugins</div>
      <nav aria-label="Kinds" className="flex flex-col gap-0.5 px-2">{(["all", ...PART_KINDS] as Shelf[]).map(tab)}</nav>
      <p className="mt-4 px-4 pb-1 text-2xs font-medium text-muted-foreground">Yours</p>
      <nav aria-label="Yours" className="flex flex-col gap-0.5 px-2">{(["installed", "updates"] as Shelf[]).map(tab)}</nav>
      <div className="mt-auto px-4 pb-4">
        <a href="https://noveo.dev/plugins" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          Make a package<ArrowUpRight className="size-3" />
        </a>
      </div>
    </aside>
  );
}

/** Under 640 px the rail is a row of chips above the list. */
function Chips({ shelf, onPick }: { shelf: Shelf; onPick: (s: Shelf) => void }) {
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:hidden" role="tablist" aria-label="Kinds">
      {(["all", ...PART_KINDS, "installed", "updates"] as Shelf[]).map((s) => (
        <Button key={s} role="tab" aria-selected={shelf === s} variant={shelf === s ? "secondary" : "ghost"} size="sm" className={cn("h-7 shrink-0 rounded-full px-3 text-xs", shelf !== s && "text-muted-foreground")} onClick={() => onPick(s)}>
          {SHELF_LABEL(s)}
        </Button>
      ))}
    </div>
  );
}

function Gallery({ shelf, entries, error, installed, updates, onPick }: {
  shelf: Shelf;
  entries: IndexEntry[] | null;
  error: string | null;
  installed: InstalledPlugin[] | null;
  updates: InstalledPlugin[];
  onPick: (s: Shelf) => void;
}) {
  const [q, setQ] = useState("");
  const anyReviewed = !!entries?.some((e) => e.reviewed);
  const [scope, setScope] = useState<"reviewed" | "all" | null>(null);
  const which = scope ?? (anyReviewed ? "reviewed" : "all");
  const [shown, setShown] = useState(PAGE);
  const own = shelf === "installed" || shelf === "updates";
  const ids = useMemo(() => new Set((installed ?? []).map((e) => e.id)), [installed]);

  const result = useMemo(() => {
    if (!entries || own) return null;
    const pool = which === "reviewed" ? entries.filter((e) => e.reviewed) : entries;
    const query = { q, type: shelf === "all" ? undefined : shelf };
    // queryIndex pages by 100 at most; "Show more" reaches into the next page when it needs to.
    const first = queryIndex(pool, { ...query, perPage: 100, page: 1 });
    if (!first.total) return null;
    const list = [...first.entries];
    for (let page = 2; page <= first.pages && list.length < shown; page++) list.push(...queryIndex(pool, { ...query, perPage: 100, page }).entries);
    return { entries: list, total: first.total };
  }, [entries, own, which, q, shelf, shown]);
  const recent = useMemo(() => (entries && shelf === "all" && !q && which === "all" ? recentlyPublished(entries, 4) : []), [entries, shelf, q, which]);
  const open = (spec: string) => showPluginsView({ kind: "package", spec });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b py-3 pr-12 pl-4 sm:pl-5">
        {!own && (
          <>
            <InputGroup className="h-8 min-w-0 flex-1 basis-48">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search plugins" aria-label="Search plugins" className="text-ui" />
            </InputGroup>
            <Segmented size="sm" fill={false} aria-label="Which plugins" value={which} onValueChange={(v) => { setScope(v); setShown(PAGE); }} options={[{ value: "reviewed", label: "Reviewed" }, { value: "all", label: "All" }]} />
          </>
        )}
        {own && <h2 className="text-title font-medium tracking-tight">{SHELF_LABEL(shelf)}</h2>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <Chips shelf={shelf} onPick={onPick} />
        <div className="space-y-6 pt-2 sm:pt-0">
          {own ? (
            <Own list={shelf === "installed" ? installed : updates} entries={entries} updates={shelf === "updates"} onOpen={open} onBrowse={() => onPick("all")} />
          ) : error ? (
            <Empty className="border">
              <EmptyTitle>The plugin list didn't load</EmptyTitle>
              <EmptyDescription>{error}</EmptyDescription>
              <Button variant="outline" size="sm" onClick={() => void loadHub(true)}>Try again</Button>
            </Empty>
          ) : !entries ? (
            <Grid>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-32 rounded-lg" />)}</Grid>
          ) : (
            <>
              {recent.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-ui font-medium">Recently published</h3>
                  <Grid>{recent.map((e) => <Card key={e.id} e={e} installed={ids.has(e.id)} onOpen={() => open(e.source)} />)}</Grid>
                </section>
              )}
              <section className="space-y-2.5">
                {recent.length > 0 && <h3 className="text-ui font-medium">Everything</h3>}
                {which === "all" && <p className="text-xs text-muted-foreground">Listed by their authors from npm and GitHub. Noveo hasn't read them.</p>}
                {result ? (
                  <>
                    <Grid>{result.entries.slice(0, shown).map((e) => <Card key={e.id} e={e} installed={ids.has(e.id)} onOpen={() => open(e.source)} />)}</Grid>
                    {result.total > shown && (
                      <div className="flex justify-center pt-1"><Button variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show more</Button></div>
                    )}
                  </>
                ) : (
                  <Empty className="border">
                    <EmptyDescription>
                      {q.trim() ? `Nothing matches “${q.trim()}”.` : which === "reviewed" ? "Nothing reviewed here yet." : `No plugins here yet. Publish one with the keyword ${KEYWORD}.`}
                    </EmptyDescription>
                    {which === "reviewed" && <Button variant="outline" size="sm" onClick={() => setScope("all")}>Show all</Button>}
                  </Empty>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

/** A listing: its mark, name, version, what it is, and what kinds of parts it has. */
function Card({ e, installed, onOpen }: { e: IndexEntry; installed: boolean; onOpen: () => void }) {
  const kinds = partSummary(e.parts).slice(0, 3);
  return (
    <Item asChild variant="outline" className="h-full min-w-0 flex-col items-stretch gap-2.5 p-3.5 text-left hover:border-foreground/25 hover:bg-accent/40">
      <button type="button" onClick={onOpen}>
        <div className="flex min-w-0 items-center gap-3">
          <PluginMark name={e.name} />
          <ItemContent className="min-w-0 gap-0">
            <ItemTitle className="w-full truncate">{titleOf(e)}</ItemTitle>
            <span className="truncate font-mono text-2xs text-muted-foreground">{e.name} · {e.version}</span>
          </ItemContent>
        </div>
        <ItemDescription className="line-clamp-2 min-h-[2lh] text-xs">{e.description || "No description."}</ItemDescription>
        <div className="mt-auto flex min-w-0 items-center gap-1.5">
          {kinds.map(([k, n]) => <Badge key={k} variant="secondary" className="font-normal">{k === "tools" ? "Tools" : countOf(k, n)}</Badge>)}
          <span className="flex-1" />
          {installed ? (
            <span className="inline-flex items-center gap-1 text-2xs text-ok-text"><Check className="size-3" /> Installed</span>
          ) : !!e.downloads && <span className="text-2xs text-muted-foreground tabular-nums">{compact(e.downloads)}</span>}
        </div>
      </button>
    </Item>
  );
}

/** Installed or with an update: the person's own, from the store. */
function Own({ list, entries, updates, onOpen, onBrowse }: { list: InstalledPlugin[] | null; entries: IndexEntry[] | null; updates: boolean; onOpen: (spec: string) => void; onBrowse: () => void }) {
  if (!list) return <Grid>{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}</Grid>;
  if (!list.length) {
    return (
      <Empty className="border">
        <EmptyDescription>{updates ? "Everything is up to date." : "Nothing installed yet."}</EmptyDescription>
        {!updates && <Button variant="outline" size="sm" onClick={onBrowse}><Blocks /> Browse plugins</Button>}
      </Empty>
    );
  }
  return (
    <ul className="divide-y rounded-lg border">
      {list.map((e) => {
        const newer = newerListing(e, entries);
        return (
          <li key={e.id}>
            <button type="button" onClick={() => onOpen(e.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none hover:bg-accent/40 focus-visible:bg-accent/60">
              <PluginMark name={e.name} className="size-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui font-medium">{titleOf(e.manifest)}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {e.version}{e.pending ? ` → ${e.pending.version}` : newer ? ` → ${newer.version}` : ""}
                  {e.pending ? " · asks for more" : !e.enabled ? " · off" : ""}
                </span>
              </span>
              {(e.pending || newer) && <Badge variant={e.pending ? "warn" : "secondary"}>{e.pending ? "Review" : "Update"}</Badge>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
