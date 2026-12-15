// The open WordPress site's database, over the site's frame when Database is chosen in the
// toolbar's view menu: its tables, their rows and structure, a row editor and a SQL box. All of it
// runs through the site's own PHP in the browser (src/wp/database.ts).
import { useEffect, useState } from "react";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowUp from "lucide-react/icons/arrow-up";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Copy from "lucide-react/icons/copy";
import DatabaseIcon from "lucide-react/icons/database";
import Ellipsis from "lucide-react/icons/ellipsis";
import FileDown from "lucide-react/icons/file-down";
import Filter from "lucide-react/icons/filter";
import History from "lucide-react/icons/history";
import Pencil from "lucide-react/icons/pencil";
import Trash2 from "lucide-react/icons/trash-2";
import X from "lucide-react/icons/x";
import Plus from "lucide-react/icons/plus";
import RotateCw from "lucide-react/icons/rotate-cw";
import Search from "lucide-react/icons/search";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/ui/utils";
import { browse, deleteRows, dropTable, emptyTable, exportTable, insertRow, listColumns, listTables, runQuery, updateRow, type Cell, type Column, type QueryResult, type RowFilter, type Rows, type Table as DbTable } from "@/wp/database";
import { useHost } from "@/wp/host";

const PAGE = 50;
type Mode = "browse" | "structure" | "sql";
const MODES = [{ value: "browse", label: "Rows" }, { value: "structure", label: "Structure" }, { value: "sql", label: "SQL" }] as const;
const fmt = new Intl.NumberFormat();

export function DatabaseView() {
  const rev = useHost((s) => s.rev);
  const [tables, setTables] = useState<DbTable[] | null>(null);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [table, setTable] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("browse");
  const [filter, setFilter] = useState("");
  // Bumped by an edit, so the table list's counts and the open table load again.
  const [changed, setChanged] = useState(0);

  useEffect(() => {
    let live = true;
    listTables().then(
      (t) => { if (!live) return; setTables(t); setTablesError(null); setTable((cur) => cur && t.some((x) => x.name === cur) ? cur : t.find((x) => x.name.endsWith("posts"))?.name ?? t[0]?.name ?? null); },
      (e: Error) => { if (live) setTablesError(e.message); },
    );
    return () => { live = false; };
  }, [rev, changed]);

  const shown = tables?.filter((t) => t.name.toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
  const current = tables?.find((t) => t.name === table);
  const bump = () => setChanged((n) => n + 1);

  return (
    <div className="@container absolute inset-0 z-20 flex bg-background">
      <aside className="hidden w-56 shrink-0 flex-col border-r @min-[640px]:flex">
        <div className="p-2">
          <InputGroup className="h-7">
            <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
            <InputGroupInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a table" aria-label="Find a table" className="text-ui" />
          </InputGroup>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Tables">
          {tables === null && !tablesError && Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="mb-1 h-7 w-full" />)}
          {tablesError && <p className="px-2 py-1 text-xs text-destructive">{tablesError}</p>}
          {shown.map((t) => (
            <button
              key={t.name}
              type="button"
              onClick={() => { setTable(t.name); if (mode === "sql") setMode("browse"); }}
              aria-current={t.name === table ? "true" : undefined}
              className={cn("flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-ui outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50", t.name === table && mode !== "sql" ? "bg-accent font-medium text-foreground" : "text-muted-foreground")}
            >
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{fmt.format(t.rows)}</span>
            </button>
          ))}
          {tables && shown.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No tables match</p>}
        </nav>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
          {tables && (
            <NativeSelect size="sm" value={table ?? ""} onChange={(e) => setTable(e.target.value)} aria-label="Table" wrapperClassName="min-w-0 @min-[640px]:hidden" className="max-w-44 truncate text-ui">
              {tables.map((t) => <NativeSelectOption key={t.name} value={t.name}>{t.name}</NativeSelectOption>)}
            </NativeSelect>
          )}
          <h2 className="hidden min-w-0 truncate text-ui font-medium @min-[640px]:block">{mode === "sql" ? "SQL" : table ?? "Database"}</h2>
          {current && mode !== "sql" && <Badge variant="muted" className="hidden tabular-nums @min-[480px]:inline-flex">{fmt.format(current.rows)} rows</Badge>}
          <Segmented size="sm" fill={false} value={mode} onValueChange={setMode} options={MODES} aria-label="View" className="ml-auto shrink-0" />
          {table && mode !== "sql" && <TableActions table={table} onChanged={bump} />}
        </header>
        <div className="relative min-h-0 flex-1">
          {mode === "sql" ? (
            <SqlPanel table={table} onChanged={bump} />
          ) : table ? (
            mode === "browse" ? <BrowsePanel key={table} table={table} changed={changed + rev} onChanged={bump} /> : <StructurePanel key={table} table={table} changed={changed + rev} />
          ) : tables ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon"><DatabaseIcon /></EmptyMedia>
                <EmptyTitle>No tables yet</EmptyTitle>
                <EmptyDescription>WordPress makes its tables when the site is set up.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/** A table's rows, a page at a time: searchable, sortable, filtered by a value, selectable; a row opens in the editor. */
function BrowsePanel({ table, changed, onChanged }: { table: string; changed: number; onChanged: () => void }) {
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<{ col: string; desc: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [eq, setEq] = useState<RowFilter["eq"]>(undefined);
  const [data, setData] = useState<(Rows & { total: number }) | null>(null);
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // What's on screen came from these arguments; anything else means a load is under way.
  const want = JSON.stringify([table, offset, sort, search, eq, changed, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== want;
  const [editing, setEditing] = useState<{ row: Cell[] | null; copy?: boolean } | null>(null);
  // Selected rows, by their primary key (JSON), so a selection survives a reload of the same page.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // The search box runs a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => { setSearch(query.trim()); setOffset(0); }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let live = true;
    void listColumns(table).then((c) => { if (live) setColumns(c); }, () => {});
    return () => { live = false; };
  }, [table, changed]);

  useEffect(() => {
    let live = true;
    browse(table, { limit: PAGE, offset, sort: sort?.col, desc: sort?.desc, search: search || undefined, eq }).then(
      (d) => { if (!live) return; setData(d); setError(null); setLoaded(want); },
      (e: Error) => { if (!live) return; setError(e.message); setLoaded(want); },
    );
    return () => { live = false; };
  }, [table, offset, sort, search, eq, changed, reload, want]);

  const keys = columns?.filter((c) => c.key === "PRI").map((c) => c.name) ?? [];
  const keyIdx = data ? keys.map((k) => data.columns.indexOf(k)) : [];
  const keyOf = (r: Cell[]) => Object.fromEntries(keys.map((k, i) => [k, r[keyIdx[i]!] ?? null]));
  const idOf = (r: Cell[]) => JSON.stringify(keyIdx.map((i) => r[i]));
  const total = data?.total ?? 0;
  const last = Math.max(0, Math.ceil(total / PAGE) - 1) * PAGE;
  const toggleSort = (col: string) => { setOffset(0); setSort((s) => (s?.col === col ? (s.desc ? null : { col, desc: true }) : { col, desc: false })); };
  const pageIds = data && keys.length > 0 ? data.rows.map(idOf) : [];
  const picked = data ? data.rows.filter((r) => selected.has(idOf(r))) : [];
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const toggleAll = () => setSelected((s) => (pageIds.every((id) => s.has(id)) ? new Set() : new Set(pageIds)));

  async function removePicked() {
    setDeleting(true);
    try {
      const n = await deleteRows(table, picked.map(keyOf));
      toast.success(n === 1 ? "1 row deleted" : `${fmt.format(n)} rows deleted`);
      setSelected(new Set());
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b px-2 text-xs text-muted-foreground">
        <InputGroup className="h-7 w-40 min-w-0 @min-[640px]:w-56">
          <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
          <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search rows" aria-label="Search rows" className="text-ui" />
        </InputGroup>
        {eq && (
          <Badge variant="secondary" className="h-6 max-w-52 gap-1 pr-0.5 font-mono">
            <span className="truncate">{eq.col} = {eq.value === null ? "NULL" : eq.value}</span>
            <Button variant="ghost" size="icon-xs" className="size-5" aria-label="Clear filter" onClick={() => { setEq(undefined); setOffset(0); }}><X /></Button>
          </Badge>
        )}
        {picked.length > 0 ? (
          <>
            <Button variant={confirmDelete ? "destructive" : "ghost"} size="xs" disabled={deleting} onClick={() => (confirmDelete ? void removePicked() : setConfirmDelete(true))}>
              {deleting ? <Spinner /> : <Trash2 />} {confirmDelete ? `Delete ${picked.length}?` : `Delete ${picked.length}`}
            </Button>
            <Button variant="quiet" size="xs" onClick={() => { setSelected(new Set()); setConfirmDelete(false); }}>Clear</Button>
          </>
        ) : (
          <Button variant="ghost" size="xs" disabled={!columns || keys.length === 0} onClick={() => setEditing({ row: null })} title={keys.length === 0 ? "This table has no primary key" : undefined}><Plus /> <span className="hidden @min-[480px]:inline">Add row</span></Button>
        )}
        <span className="ml-auto shrink-0 tabular-nums">{total === 0 ? "No rows" : `${fmt.format(offset + 1)}–${fmt.format(Math.min(offset + PAGE, total))} of ${fmt.format(total)}`}</span>
        <Button variant="ghost" size="icon-xs" aria-label="Previous page" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon-xs" aria-label="Next page" disabled={offset >= last} onClick={() => setOffset(offset + PAGE)}><ChevronRight /></Button>
        <Button variant="ghost" size="icon-xs" aria-label="Reload" onClick={() => setReload((n) => n + 1)}>{loading && data ? <Spinner className="size-3" /> : <RotateCw />}</Button>
      </div>
      {error ? (
        <p className="p-4 text-ui text-destructive">{error}</p>
      ) : data ? (
        <Grid
          rows={data}
          sort={sort}
          onSort={toggleSort}
          onOpen={keys.length > 0 ? (row) => setEditing({ row }) : undefined}
          select={keys.length > 0 ? { has: (r) => selected.has(idOf(r)), toggle: (r) => toggle(idOf(r)), all: pageIds.length > 0 && pageIds.every((id) => selected.has(id)), some: pageIds.some((id) => selected.has(id)), toggleAll } : undefined}
          actions={{
            filter: (col, value) => { setEq({ col, value }); setOffset(0); },
            ...(keys.length > 0 && { edit: (row) => setEditing({ row }), duplicate: (row) => setEditing({ row, copy: true }) }),
          }}
          empty={search || eq ? "No rows match" : "This table is empty"}
        />
      ) : (
        <GridSkeleton />
      )}
      {editing && columns && data && (
        <RowDialog
          table={table}
          columns={columns}
          keys={keys}
          row={editing.row ? Object.fromEntries(data.columns.map((c, i) => [c, editing.row![i] ?? null])) : null}
          copy={editing.copy}
          onDuplicate={() => setEditing((e) => e && { ...e, copy: true })}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
    </div>
  );
}

const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => toast(`${what} copied`), () => toast.error("Couldn't copy"));

/**
 * Rows as a table with a sticky header. Long values are cut to one line; NULL shows as such.
 * Right-clicking a cell offers copying it or its row, then `actions`.
 */
function Grid({ rows, sort, onSort, onOpen, select, actions, empty }: {
  rows: Rows;
  sort?: { col: string; desc: boolean } | null;
  onSort?: (col: string) => void;
  onOpen?: (row: Cell[]) => void;
  select?: { has: (row: Cell[]) => boolean; toggle: (row: Cell[]) => void; all: boolean; some: boolean; toggleAll: () => void };
  actions?: CellActions;
  empty: string;
}) {
  // The cell a context menu was opened on, so its items know which column and value.
  const [at, setAt] = useState({ row: 0, col: 0 });
  if (rows.columns.length === 0 || rows.rows.length === 0) {
    return <p className="p-4 text-ui text-muted-foreground">{empty}</p>;
  }
  const rowJson = (r: Cell[]) => JSON.stringify(Object.fromEntries(rows.columns.map((c, i) => [c, r[i] ?? null])), null, 2);
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <ContextMenu modal={false}>
        <ContextMenuTrigger asChild>
          <Table className="font-mono text-xs">
            <TableHeader className="sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-0">
              <TableRow className="hover:bg-transparent">
                {select && (
                  <TableHead className="w-8">
                    <Checkbox checked={select.all ? true : select.some ? "indeterminate" : false} onCheckedChange={select.toggleAll} aria-label="Select all rows on this page" />
                  </TableHead>
                )}
                {rows.columns.map((c) => (
                  <TableHead key={c} className="font-sans text-2xs text-muted-foreground" aria-sort={sort?.col === c ? (sort.desc ? "descending" : "ascending") : undefined}>
                    {onSort ? (
                      <button type="button" onClick={() => onSort(c)} className="inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
                        {c}
                        {sort?.col === c && (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                      </button>
                    ) : c}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.rows.map((r, i) => {
                const on = select?.has(r) ?? false;
                return (
                  <TableRow
                    key={i}
                    data-state={on ? "selected" : undefined}
                    onClick={onOpen ? () => onOpen(r) : undefined}
                    onKeyDown={onOpen ? (e) => { if (e.key === "Enter") onOpen(r); } : undefined}
                    tabIndex={onOpen ? 0 : undefined}
                    className={cn(onOpen && "cursor-pointer outline-none focus-visible:bg-muted")}
                  >
                    {select && (
                      <TableCell className="w-8" onClick={(e) => e.stopPropagation()}>
                        <Checkbox checked={on} onCheckedChange={() => select.toggle(r)} aria-label="Select row" />
                      </TableCell>
                    )}
                    {r.map((v, j) => (
                      <TableCell key={j} className="max-w-72 truncate" onContextMenu={() => setAt({ row: i, col: j })}>
                        {v === null ? <span className="text-muted-foreground/70 italic">NULL</span> : v === "" ? <span className="text-muted-foreground/70">empty</span> : v.length > 300 ? v.slice(0, 300) : v}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ContextMenuTrigger>
        <CellMenu rows={rows} at={at} rowJson={rowJson} actions={actions} />
      </ContextMenu>
    </div>
  );
}

type CellActions = { filter?: (col: string, value: Cell) => void; edit?: (row: Cell[]) => void; duplicate?: (row: Cell[]) => void };

function CellMenu({ rows, at, rowJson, actions }: { rows: Rows; at: { row: number; col: number }; rowJson: (r: Cell[]) => string; actions?: CellActions }) {
  const row = rows.rows[at.row];
  const col = rows.columns[at.col];
  if (!row || col === undefined) return null;
  const value = row[at.col] ?? null;
  return (
    <ContextMenuContent className="w-52">
      <ContextMenuItem onSelect={() => copy(value ?? "NULL", "Value")}><Copy /> Copy value</ContextMenuItem>
      <ContextMenuItem onSelect={() => copy(rowJson(row), "Row")}><Copy /> Copy row as JSON</ContextMenuItem>
      {actions && <ContextMenuSeparator />}
      {actions?.filter && <ContextMenuItem onSelect={() => actions.filter!(col, value)}><Filter /> Rows with this value</ContextMenuItem>}
      {actions?.edit && <ContextMenuItem onSelect={() => actions.edit!(row)}><Pencil /> Edit row</ContextMenuItem>}
      {actions?.duplicate && <ContextMenuItem onSelect={() => actions.duplicate!(row)}><Copy /> Duplicate row</ContextMenuItem>}
    </ContextMenuContent>
  );
}

/** The open table's menu: export it, empty it or drop it. The last two ask first. */
function TableActions({ table, onChanged }: { table: string; onChanged: () => void }) {
  const [ask, setAsk] = useState<"empty" | "drop" | null>(null);
  const [busy, setBusy] = useState(false);

  async function download(format: "csv" | "sql") {
    const id = toast.loading(`Exporting ${table}`);
    try {
      const blob = await exportTable(table, format);
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${table}.${format}` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast.success(`${table}.${format} saved`, { id });
    } catch (e) {
      toast.error((e as Error).message, { id });
    }
  }

  async function confirm() {
    if (!ask) return;
    setBusy(true);
    try {
      await (ask === "empty" ? emptyTable(table) : dropTable(table));
      toast.success(ask === "empty" ? `${table} emptied` : `${table} dropped`);
      setAsk(null);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label="Table actions" className="size-7 text-muted-foreground"><Ellipsis /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel className="truncate text-2xs font-normal text-muted-foreground">{table}</DropdownMenuLabel>
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void download("csv")}><FileDown className="size-3.5" /> Export CSV</DropdownMenuItem>
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => void download("sql")}><FileDown className="size-3.5" /> Export SQL</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => setAsk("empty")}><Trash2 className="size-3.5" /> Empty table…</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" className="gap-2 text-ui" onSelect={() => setAsk("drop")}><Trash2 className="size-3.5" /> Drop table…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={ask !== null} onOpenChange={(o) => { if (!o && !busy) setAsk(null); }}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{ask === "drop" ? `Drop ${table}?` : `Empty ${table}?`}</DialogTitle>
            <DialogDescription>{ask === "drop" ? "The table and every row in it are deleted. This can't be undone." : "Every row is deleted and the table stays. This can't be undone."}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setAsk(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>{busy && <Spinner />}{ask === "drop" ? "Drop table" : "Empty table"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function GridSkeleton() {
  return (
    <div className="space-y-2 p-3" aria-busy="true">
      {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-5 w-full" />)}
    </div>
  );
}

/** A table's columns: name, type, NULL, key, default and extra. */
function StructurePanel({ table, changed }: { table: string; changed: number }) {
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listColumns(table).then((c) => { if (live) { setColumns(c); setError(null); } }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [table, changed]);
  if (error) return <p className="p-4 text-ui text-destructive">{error}</p>;
  if (!columns) return <GridSkeleton />;
  return (
    <div className="absolute inset-0 overflow-auto">
      <Table>
        <TableHeader className="sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            {["Column", "Type", "Null", "Default", ""].map((h, i) => <TableHead key={i} className="text-2xs text-muted-foreground">{h}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {columns.map((c) => (
            <TableRow key={c.name}>
              <TableCell className="font-mono text-xs font-medium">{c.name}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{c.type}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{c.nullable ? "Yes" : "No"}</TableCell>
              <TableCell className="max-w-48 truncate font-mono text-xs text-muted-foreground">{c.default ?? <span className="italic">NULL</span>}</TableCell>
              <TableCell className="space-x-1">
                {c.key === "PRI" && <Badge variant="secondary">Primary</Badge>}
                {c.key === "UNI" && <Badge variant="outline">Unique</Badge>}
                {c.key === "MUL" && <Badge variant="outline">Index</Badge>}
                {c.extra.includes("auto_increment") && <Badge variant="muted">Auto</Badge>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

// The last 20 queries run, in this browser only; storage can be off (a private window).
const HISTORY = "noveo.wp.sqlHistory";
function readHistory(): string[] {
  try { const v = JSON.parse(localStorage.getItem(HISTORY) ?? "[]") as unknown; return Array.isArray(v) ? v.filter((q): q is string => typeof q === "string") : []; } catch { return []; }
}
function saveHistory(h: string[]): string[] {
  try { localStorage.setItem(HISTORY, JSON.stringify(h)); } catch {}
  return h;
}

/** A SQL box: MySQL, as WordPress speaks it. Runs with ⌘↵; rows or how many changed show under it. */
function SqlPanel({ table, onChanged }: { table: string | null; onChanged: () => void }) {
  const [sql, setSql] = useState(() => (table ? `SELECT * FROM \`${table}\` LIMIT 50;` : "SHOW TABLES;"));
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<string[]>(readHistory);
  const mac = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform);

  async function run() {
    if (!sql.trim() || running) return;
    setRunning(true);
    try {
      const r = await runQuery(sql);
      setHistory((h) => saveHistory([sql.trim(), ...h.filter((q) => q !== sql.trim())].slice(0, 20)));
      setResult(r);
      setError(null);
      if ("affected" in r) onChanged();
    } catch (e) {
      setError((e as Error).message);
      setResult(null);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="shrink-0 space-y-2 border-b p-2">
        <Textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void run(); } }}
          aria-label="SQL"
          spellCheck={false}
          className="min-h-24 resize-y font-mono text-xs"
        />
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => void run()} disabled={running || !sql.trim()}>
            {running && <Spinner />} Run <Kbd className="ml-1 hidden sm:inline-flex">{mac ? "⌘" : "Ctrl"} ↵</Kbd>
          </Button>
          {history.length > 0 && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="text-muted-foreground"><History /> <span className="hidden @min-[480px]:inline">History</span></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
                {history.map((q) => <DropdownMenuItem key={q} className="font-mono text-xs" onSelect={() => setSql(q)}><span className="truncate">{q.replace(/\s+/g, " ")}</span></DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {error && <p className="min-w-0 truncate text-xs text-destructive" title={error}>{error}</p>}
          {result && "affected" in result && <p className="text-xs text-muted-foreground">{result.affected === 1 ? "1 row changed" : `${fmt.format(result.affected)} rows changed`}{result.insertId > 0 && ` · new id ${result.insertId}`}</p>}
          {result && "rows" in result && <p className="text-xs text-muted-foreground">{result.truncated ? `First ${fmt.format(result.rows.length)} rows` : result.rows.length === 1 ? "1 row" : `${fmt.format(result.rows.length)} rows`}</p>}
        </div>
      </div>
      {result && "rows" in result && <Grid rows={result} empty="No rows" />}
    </div>
  );
}

/** Edits a row by its primary key, or adds one (`row` null). Each field can be set to NULL where the column allows it. */
function RowDialog({ table, columns, keys, row, copy: duplicate, onDuplicate, onClose, onSaved }: { table: string; columns: Column[]; keys: string[]; row: Record<string, Cell> | null; copy?: boolean; onDuplicate: () => void; onClose: () => void; onSaved: () => void }) {
  // A duplicate starts from the row's values, less its auto-numbered column.
  const start = (row: Record<string, Cell> | null, dup: boolean) => Object.fromEntries(columns.map((c) => [c.name,
    row && !(dup && c.extra.includes("auto_increment")) ? row[c.name] ?? null : c.extra.includes("auto_increment") ? null : c.default ?? (c.nullable ? null : "")]));
  const [values, setValues] = useState<Record<string, Cell>>(() => start(row, !!duplicate));
  const [wasDuplicate, setWasDuplicate] = useState(!!duplicate);
  if (wasDuplicate !== !!duplicate) { setWasDuplicate(!!duplicate); setValues(start(row, !!duplicate)); }
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = row && !duplicate ? Object.fromEntries(keys.map((k) => [k, row[k] ?? null])) : null;
  const [find, setFind] = useState("");
  const shownColumns = columns.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()));

  async function act(f: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await f();
      toast.success(done);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function save() {
    if (key) {
      const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== row?.[k]));
      if (Object.keys(changed).length === 0) return onClose();
      void act(() => updateRow(table, key, changed), "Row saved");
    } else {
      // An empty auto-increment column is left for the database to number.
      const out = Object.fromEntries(Object.entries(values).filter(([k, v]) => !(v === null && columns.find((c) => c.name === k)?.extra.includes("auto_increment"))));
      void act(() => insertRow(table, out), "Row added");
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      {/* Wider and capped lower than a dialog's default, so a 20-column row stays a short scroll. */}
      <DialogContent size="lg" className="sm:max-h-[min(44rem,calc(100dvh-4rem))] sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle>{key ? "Edit row" : duplicate ? "Duplicate row" : "Add row"}</DialogTitle>
          <DialogDescription className="truncate font-mono text-xs">{table}{key && ` · ${keys.map((k) => `${k} ${key[k]}`).join(", ")}`}</DialogDescription>
        </DialogHeader>
        {columns.length > 8 && (
          <div className="shrink-0 px-6 pb-3">
            <InputGroup className="h-8">
              <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
              <InputGroupInput value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find a field · ${columns.length}`} aria-label="Find a field" className="text-ui" />
            </InputGroup>
          </div>
        )}
        <DialogBody className="space-y-0 border-t pt-1">
          {shownColumns.map((c) => {
            const v = values[c.name] ?? null;
            const id = `db-field-${c.name}`;
            const long = (v?.length ?? 0) > 80 || /text|blob/i.test(c.type);
            const edited = key && row ? v !== row[c.name] : false;
            const set = (x: Cell) => setValues((s) => ({ ...s, [c.name]: x }));
            return (
              // One line per column on a wide screen: its name and type on the left, the value on the right.
              <Field key={c.name} className="grid gap-1 border-b py-2 last:border-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3 sm:space-y-0">
                <div className="flex min-w-0 items-center gap-2 sm:h-7 sm:flex-col sm:items-start sm:justify-center sm:gap-0">
                  <FieldLabel htmlFor={id} className="flex min-w-0 items-center gap-1.5 font-mono text-xs">
                    <span className="truncate" title={c.name}>{c.name}</span>
                    {edited && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Changed" />}
                  </FieldLabel>
                  <span className="truncate font-mono text-2xs text-muted-foreground" title={c.type}>{c.type}</span>
                </div>
                <div className="flex min-w-0 items-start gap-2">
                  {long ? (
                    <Textarea id={id} value={v ?? ""} disabled={v === null && c.nullable} placeholder={v === null ? "NULL" : undefined} onChange={(e) => set(e.target.value)} rows={3} className="field-sizing-fixed h-[4.5rem] min-h-7 resize-y py-1.5 font-mono text-xs" spellCheck={false} />
                  ) : (
                    <Input id={id} value={v ?? ""} disabled={v === null && c.nullable} placeholder={v === null ? (c.extra.includes("auto_increment") && !key ? "Automatic" : "NULL") : undefined} onChange={(e) => set(e.target.value)} className="h-7 font-mono text-xs" spellCheck={false} />
                  )}
                  {c.nullable && (
                    <label className="flex h-7 shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                      <Checkbox checked={v === null} onCheckedChange={(on) => set(on ? null : "")} />
                      NULL
                    </label>
                  )}
                </div>
              </Field>
            );
          })}
          {shownColumns.length === 0 && <p className="py-3 text-xs text-muted-foreground">No fields match</p>}
        </DialogBody>
        {error && <p className="shrink-0 border-t px-6 py-2 text-xs text-destructive">{error}</p>}
        <DialogFooter>
          {key && (
            <Button variant={confirmDelete ? "destructive" : "ghost"} className="sm:mr-auto" disabled={busy} onClick={() => (confirmDelete ? void act(() => deleteRows(table, [key]), "Row deleted") : setConfirmDelete(true))}>
              {confirmDelete ? "Delete this row" : "Delete"}
            </Button>
          )}
          {key && <Button variant="ghost" disabled={busy} onClick={onDuplicate}><Copy /> Duplicate</Button>}
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={save}>{busy && <Spinner />}{key ? "Save" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
