// The agent's database tools (db_schema, db_query, migrate: src/tools/db.ts) on the tab's
// Postgres (PGlite, src/pg/index.ts), run in the page. Pure: it takes the database and the
// migration files, so scripts/pg-tools.test.mjs drives it with a real in-memory PGlite.
//
// The answers are text for the model: rows as a compact table, capped.

/** What these tools need of PGlite (its Transaction has the same query and exec). */
export type ToolDb = {
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- PGlite's own signature: callers name the row type
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<Array<{ rows: Record<string, unknown>[]; fields: { name: string }[]; affectedRows?: number }>>;
  transaction<T>(fn: (tx: Pick<ToolDb, "query" | "exec">) => Promise<T>): Promise<T>;
};

export type DbRequest = { op: "query"; sql: string; write: boolean } | { op: "schema" } | { op: "migrate" };
export type Migration = { name: string; text: string };

const MAX_ROWS = 200;

function table(rows: Record<string, unknown>[], cols: string[]): string {
  if (!rows.length) return "(no rows)";
  const cell = (v: unknown) => (v === null || v === undefined ? "null" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\s+/g, " ").slice(0, 200);
  const lines = rows.slice(0, MAX_ROWS).map((r) => cols.map((c) => cell(r[c])).join(" | "));
  return [cols.join(" | "), ...lines, rows.length > MAX_ROWS ? `… ${rows.length - MAX_ROWS} more rows` : ""].filter(Boolean).join("\n");
}

const plural = (n: number) => `${n} row${n === 1 ? "" : "s"}`;

/** One or more statements; read-only unless `write` (Postgres refuses writes in a READ ONLY transaction). */
export async function query(db: ToolDb, sql: string, write: boolean): Promise<string> {
  const results = await db.transaction(async (tx) => {
    if (!write) await tx.exec("SET TRANSACTION READ ONLY");
    return tx.exec(sql);
  });
  return results
    .map((r) => (r.fields.length ? `${table(r.rows, r.fields.map((f) => f.name))}\n(${plural(r.rows.length)})` : `OK${r.affectedRows ? `, ${plural(r.affectedRows)}` : ""}`))
    .join("\n\n");
}

export async function schema(db: ToolDb): Promise<string> {
  const cols = (await db.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(`
    select c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
    order by c.table_name, c.ordinal_position`)).rows;
  const keys = (await db.query<{ table_name: string; constraint_type: string; column_name: string; ref_table: string | null; ref_column: string | null }>(`
    select tc.table_name, tc.constraint_type, kcu.column_name, ccu.table_name as ref_table, ccu.column_name as ref_column
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    left join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and tc.constraint_type = 'FOREIGN KEY'
    where tc.table_schema = 'public' and tc.constraint_type in ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')`)).rows;
  if (!cols.length) return "No tables yet. Write a migration (migrate with name and sql) to create some.";
  const byTable = new Map<string, string[]>();
  for (const c of cols) {
    if (!byTable.has(c.table_name)) byTable.set(c.table_name, []);
    const k = keys
      .filter((x) => x.table_name === c.table_name && x.column_name === c.column_name)
      .map((x) => (x.constraint_type === "PRIMARY KEY" ? "primary key" : x.constraint_type === "UNIQUE" ? "unique" : `references ${x.ref_table}(${x.ref_column})`));
    byTable.get(c.table_name)!.push(`  ${c.column_name} ${c.data_type}${c.is_nullable === "NO" ? " not null" : ""}${c.column_default ? ` default ${c.column_default}` : ""}${k.length ? " " + k.join(" ") : ""}`);
  }
  return [...byTable].map(([t, lines]) => `${t}\n${lines.join("\n")}`).join("\n\n");
}

/** Applies the migrations not yet applied, in name order, each in its own transaction. */
export async function migrate(db: ToolDb, files: Migration[]): Promise<string> {
  await db.exec("create table if not exists __migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ name: string }>("select name from __migrations")).rows.map((r) => r.name));
  const applied: string[] = [];
  for (const { name, text } of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(name)) continue;
    try {
      await db.transaction(async (tx) => {
        await tx.exec(text);
        await tx.query("insert into __migrations (name) values ($1)", [name]);
      });
    } catch (e) {
      throw new Error(`${name} failed, nothing of it was applied: ${(e as Error).message}${applied.length ? `\n(Applied before it: ${applied.join(", ")})` : ""}`, { cause: e });
    }
    applied.push(name);
  }
  return applied.length ? `Applied ${applied.join(", ")}.` : `No pending migrations (${done.size} applied).`;
}

export function run(req: DbRequest, db: ToolDb, readMigrations: () => Promise<Migration[]>): Promise<string> {
  if (req.op === "query") return query(db, req.sql, req.write);
  if (req.op === "schema") return schema(db);
  return readMigrations().then((files) => migrate(db, files));
}
