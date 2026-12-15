// The open WordPress site's database, over the site's frame when Database is chosen in the
// toolbar's view menu: its tables, their rows and structure, a row editor and a SQL box. All of it
// runs through the site's own PHP in the browser (src/wp/database.ts).
import { useEffect, useState } from "react";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowUp from "lucide-react/icons/arrow-up";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import DatabaseIcon from "lucide-react/icons/database";
import Plus from "lucide-react/icons/plus";
import RotateCw from "lucide-react/icons/rotate-cw";
import Search from "lucide-react/icons/search";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { browse, deleteRow, insertRow, listColumns, listTables, runQuery, updateRow, type Cell, type Column, type QueryResult, type Rows, type Table as DbTable } from "@/wp/database";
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

/** A table's rows, a page at a time, sortable; a row opens in the editor. */
function BrowsePanel({ table, changed, onChanged }: { table: string; changed: number; onChanged: () => void }) {
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<{ col: string; desc: boolean } | null>(null);
  const [data, setData] = useState<(Rows & { total: number }) | null>(null);
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // What's on screen came from these arguments; anything else means a load is under way.
  const want = JSON.stringify([table, offset, sort, changed, reload]);
  const [loaded, setLoaded] = useState<string | null>(null);
  const loading = loaded !== want;
  const [editing, setEditing] = useState<{ row: Cell[] | null } | null>(null);

  useEffect(() => {
    let live = true;
    void listColumns(table).then((c) => { if (live) setColumns(c); }, () => {});
    return () => { live = false; };
  }, [table, changed]);

  useEffect(() => {
    let live = true;
    browse(table, { limit: PAGE, offset, sort: sort?.col, desc: sort?.desc }).then(
      (d) => { if (!live) return; setData(d); setError(null); setLoaded(want); },
      (e: Error) => { if (!live) return; setError(e.message); setLoaded(want); },
    );
    return () => { live = false; };
  }, [table, offset, sort, changed, reload, want]);

  const keys = columns?.filter((c) => c.key === "PRI").map((c) => c.name) ?? [];
  const total = data?.total ?? 0;
  const last = Math.max(0, Math.ceil(total / PAGE) - 1) * PAGE;
  const toggleSort = (col: string) => { setOffset(0); setSort((s) => (s?.col === col ? (s.desc ? null : { col, desc: true }) : { col, desc: false })); };

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2 text-xs text-muted-foreground">
        <Button variant="ghost" size="xs" disabled={!columns || keys.length === 0} onClick={() => setEditing({ row: null })} title={keys.length === 0 ? "This table has no primary key" : undefined}><Plus /> Add row</Button>
        <span className="ml-auto tabular-nums">{total === 0 ? "No rows" : `${fmt.format(offset + 1)}–${fmt.format(Math.min(offset + PAGE, total))} of ${fmt.format(total)}`}</span>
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
          empty="This table is empty"
        />
      ) : (
        <GridSkeleton />
      )}
      {editing && columns && (
        <RowDialog
          table={table}
          columns={columns}
          keys={keys}
          row={editing.row ? Object.fromEntries(data!.columns.map((c, i) => [c, editing.row![i] ?? null])) : null}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }}
        />
      )}
    </div>
  );
}

/** Rows as a table with a sticky header. Long values are cut to one line; NULL shows as such. */
function Grid({ rows, sort, onSort, onOpen, empty }: { rows: Rows; sort?: { col: string; desc: boolean } | null; onSort?: (col: string) => void; onOpen?: (row: Cell[]) => void; empty: string }) {
  if (rows.columns.length === 0 || rows.rows.length === 0) {
    return <p className="p-4 text-ui text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <Table className="font-mono text-xs">
        <TableHeader className="sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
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
          {rows.rows.map((r, i) => (
            <TableRow
              key={i}
              onClick={onOpen ? () => onOpen(r) : undefined}
              onKeyDown={onOpen ? (e) => { if (e.key === "Enter") onOpen(r); } : undefined}
              tabIndex={onOpen ? 0 : undefined}
              className={cn(onOpen && "cursor-pointer outline-none focus-visible:bg-muted")}
            >
              {r.map((v, j) => (
                <TableCell key={j} className="max-w-72 truncate">
                  {v === null ? <span className="text-muted-foreground/70 italic">NULL</span> : v === "" ? <span className="text-muted-foreground/70">empty</span> : v.length > 300 ? v.slice(0, 300) : v}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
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

/** A SQL box: MySQL, as WordPress speaks it. Runs with ⌘↵; rows or how many changed show under it. */
function SqlPanel({ table, onChanged }: { table: string | null; onChanged: () => void }) {
  const [sql, setSql] = useState(() => (table ? `SELECT * FROM \`${table}\` LIMIT 50;` : "SHOW TABLES;"));
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const mac = typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform);

  async function run() {
    if (!sql.trim() || running) return;
    setRunning(true);
    try {
      const r = await runQuery(sql);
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
function RowDialog({ table, columns, keys, row, onClose, onSaved }: { table: string; columns: Column[]; keys: string[]; row: Record<string, Cell> | null; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, Cell>>(() =>
    Object.fromEntries(columns.map((c) => [c.name, row ? row[c.name] ?? null : c.extra.includes("auto_increment") ? null : c.default ?? (c.nullable ? null : "")])),
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = row ? Object.fromEntries(keys.map((k) => [k, row[k] ?? null])) : null;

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
      const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== row![k]));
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
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{key ? "Edit row" : "Add row"}</DialogTitle>
          <DialogDescription className="font-mono text-xs">{table}{key && ` · ${keys.map((k) => `${k} ${key[k]}`).join(", ")}`}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {columns.map((c) => {
            const v = values[c.name] ?? null;
            const id = `db-field-${c.name}`;
            const long = (v?.length ?? 0) > 60 || /text|blob/i.test(c.type);
            return (
              <Field key={c.name}>
                <div className="flex items-center gap-2">
                  <FieldLabel htmlFor={id} className="font-mono text-xs">{c.name}</FieldLabel>
                  <span className="font-mono text-2xs text-muted-foreground">{c.type}</span>
                  {c.nullable && (
                    <label className="ml-auto flex items-center gap-1.5 text-2xs text-muted-foreground">
                      <Checkbox checked={v === null} onCheckedChange={(on) => setValues((s) => ({ ...s, [c.name]: on ? null : "" }))} />
                      NULL
                    </label>
                  )}
                </div>
                {long ? (
                  <Textarea id={id} value={v ?? ""} disabled={v === null && c.nullable} placeholder={v === null ? "NULL" : undefined} onChange={(e) => setValues((s) => ({ ...s, [c.name]: e.target.value }))} className="max-h-60 min-h-16 font-mono text-xs" spellCheck={false} />
                ) : (
                  <Input id={id} value={v ?? ""} disabled={v === null && c.nullable} placeholder={v === null ? (c.extra.includes("auto_increment") && !key ? "Automatic" : "NULL") : undefined} onChange={(e) => setValues((s) => ({ ...s, [c.name]: e.target.value }))} className="h-8 font-mono text-xs" spellCheck={false} />
                )}
              </Field>
            );
          })}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          {key && (
            <Button variant={confirmDelete ? "destructive" : "ghost"} className="sm:mr-auto" disabled={busy} onClick={() => (confirmDelete ? void act(() => deleteRow(table, key), "Row deleted") : setConfirmDelete(true))}>
              {confirmDelete ? "Delete this row" : "Delete"}
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={save}>{busy && <Spinner />}{key ? "Save" : "Add"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
