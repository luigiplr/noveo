// The database tools' client, run with Node in the guest (src/db/guestDb.ts copies it next to
// the app's packages). It reads one request as JSON on stdin and prints the answer as text.
// `run` takes the postgres.js client as an argument so scripts/db-script.test.mjs drives it
// with a fake one.

const MAX_ROWS = 200;
const MIGRATIONS = "db/migrations";

/** Rows as a compact table of JSON values, capped. */
function table(rows) {
  if (!rows.length) return "(no rows)";
  const cols = Object.keys(rows[0]);
  const cell = (v) => (v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\s+/g, " ").slice(0, 200);
  const lines = rows.slice(0, MAX_ROWS).map((r) => cols.map((c) => cell(r[c])).join(" | "));
  return [cols.join(" | "), ...lines, rows.length > MAX_ROWS ? `… ${rows.length - MAX_ROWS} more rows` : ""].filter(Boolean).join("\n");
}

/** One statement's result, or several (a simple query with ;). */
function results(r) {
  const list = Array.isArray(r) && r.length && Array.isArray(r[0]) ? r : [r];
  return list.map((x) => (x.command && x.command !== "SELECT" && !x.length ? `${x.command} ${x.count ?? ""}`.trim() : `${table([...x])}\n(${x.count ?? x.length} row${(x.count ?? x.length) === 1 ? "" : "s"})`)).join("\n\n");
}

export async function query(sql, text, write) {
  // Read-only by default: Postgres itself refuses a write inside a READ ONLY transaction.
  const r = await sql.begin(write ? "read write" : "read only", (tx) => tx.unsafe(text).simple());
  return results(r);
}

export async function schema(sql) {
  const cols = await sql`
    select c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
    order by c.table_name, c.ordinal_position`;
  const keys = await sql`
    select tc.table_name, tc.constraint_type, kcu.column_name, ccu.table_name as ref_table, ccu.column_name as ref_column
    from information_schema.table_constraints tc
    join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
    left join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and tc.constraint_type = 'FOREIGN KEY'
    where tc.table_schema = 'public' and tc.constraint_type in ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')`;
  if (!cols.length) return "No tables yet. Write a migration (migrate with name and sql) to create some.";
  const byTable = new Map();
  for (const c of cols) {
    if (!byTable.has(c.table_name)) byTable.set(c.table_name, []);
    const k = keys.filter((x) => x.table_name === c.table_name && x.column_name === c.column_name)
      .map((x) => (x.constraint_type === "PRIMARY KEY" ? "primary key" : x.constraint_type === "UNIQUE" ? "unique" : `references ${x.ref_table}(${x.ref_column})`));
    byTable.get(c.table_name).push(`  ${c.column_name} ${c.data_type}${c.is_nullable === "NO" ? " not null" : ""}${c.column_default ? ` default ${c.column_default}` : ""}${k.length ? " " + k.join(" ") : ""}`);
  }
  return [...byTable].map(([t, lines]) => `${t}\n${lines.join("\n")}`).join("\n\n");
}

/** Applies db/migrations/*.sql not yet applied, in name order, each in its own transaction. */
export async function migrate(sql, files) {
  await sql`create table if not exists __migrations (name text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql`select name from __migrations`).map((r) => r.name));
  const applied = [];
  for (const { name, text } of files.sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(name)) continue;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(text).simple();
        await tx`insert into __migrations (name) values (${name})`;
      });
    } catch (e) {
      throw new Error(`${name} failed, nothing of it was applied: ${e.message}${applied.length ? `\n(Applied before it: ${applied.join(", ")})` : ""}`);
    }
    applied.push(name);
  }
  return applied.length ? `Applied ${applied.join(", ")}.` : `No pending migrations (${done.size} applied).`;
}

export async function run(req, sql, readMigrations) {
  if (req.op === "query") return query(sql, req.sql, !!req.write);
  if (req.op === "schema") return schema(sql);
  if (req.op === "migrate") return migrate(sql, await readMigrations());
  throw new Error(`unknown op ${req.op}`);
}

async function main() {
  const { readFile, readdir } = await import("node:fs/promises");
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const req = JSON.parse(input);
  const { default: postgres } = await import("postgres");
  const sql = postgres(req.url, { max: 1, prepare: false, onnotice: () => {}, connect_timeout: 15 });
  const readMigrations = async () => {
    const names = (await readdir(MIGRATIONS).catch(() => [])).filter((n) => n.endsWith(".sql"));
    return Promise.all(names.map(async (name) => ({ name, text: await readFile(`${MIGRATIONS}/${name}`, "utf8") })));
  };
  try {
    console.log(await run(req, sql, readMigrations));
  } catch (e) {
    console.error(e.message ?? String(e));
    process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) await main();
