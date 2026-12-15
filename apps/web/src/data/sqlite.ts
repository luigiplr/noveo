// query_sqlite's work (src/tools/data.ts): a project's SQLite file, opened in memory from its
// bytes with the official SQLite Wasm build, queried, and its new bytes when a write changed it.
// It takes the loaded module, so scripts/data-tools.test.mjs drives it with SQLite's Node build.
import type { Database, PreparedStatement, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { formatTable, MAX_ROWS } from "./table.ts";

export type SqliteRequest = { sql?: string; schema?: boolean; write?: boolean };
export type SqliteAnswer = { text: string; bytes?: Uint8Array };

const HEADER = "SQLite format 3\0";

/** Opens a copy of `bytes` (null: a new, empty database). Writes fail unless `write`. */
function open(sqlite3: Sqlite3Static, bytes: Uint8Array | null, write: boolean): Database {
  const db = new sqlite3.oo1.DB(":memory:");
  if (!bytes?.length) return db;
  if (new TextDecoder().decode(bytes.subarray(0, 16)) !== HEADER) {
    db.close();
    throw new Error("Not a SQLite database.");
  }
  const copy = bytes.slice();
  // A WAL-mode file opens in memory only as rollback mode (header bytes 18 and 19); put back on export.
  if (copy[18] === 2) copy[18] = copy[19] = 1;
  const { capi, wasm } = sqlite3;
  const p = wasm.allocFromTypedArray(copy);
  const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | (write ? capi.SQLITE_DESERIALIZE_RESIZEABLE : capi.SQLITE_DESERIALIZE_READONLY);
  try {
    db.checkRc(capi.sqlite3_deserialize(db, "main", p, copy.length, copy.length, flags));
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

function schema(db: Database): string {
  const tables = db.exec({ sql: "select name, type from sqlite_schema where type in ('table', 'view') and name not like 'sqlite_%' order by name", rowMode: "array", returnValue: "resultRows" }) as [string, string][];
  if (!tables.length) return "No tables.";
  return tables.map(([name, type]) => {
    const fks = db.exec({ sql: "select \"from\", \"table\", \"to\" from pragma_foreign_key_list(?)", bind: [name], rowMode: "array", returnValue: "resultRows" }) as [string, string, string | null][];
    const cols = db.exec({ sql: "select name, type, \"notnull\", dflt_value, pk from pragma_table_info(?)", bind: [name], rowMode: "array", returnValue: "resultRows" }) as [string, string, number, string | null, number][];
    const lines = cols.map(([col, t, notnull, dflt, pk]) => {
      const fk = fks.find((f) => f[0] === col);
      return `  ${col}${t ? ` ${t}` : ""}${notnull ? " not null" : ""}${dflt !== null ? ` default ${dflt}` : ""}${pk ? " primary key" : ""}${fk ? ` references ${fk[1]}${fk[2] ? `(${fk[2]})` : ""}` : ""}`;
    });
    return `${name}${type === "view" ? " (view)" : ""}\n${lines.join("\n")}`;
  }).join("\n\n");
}

function query(db: Database, sql: string): string {
  // One result set per statement that returned rows: exec hands over each row's statement.
  const sets: { cols: string[]; rows: unknown[][]; more: boolean }[] = [];
  let last: PreparedStatement | undefined;
  db.exec({
    sql,
    rowMode: "stmt",
    callback: (stmt) => {
      if (stmt !== last) {
        last = stmt;
        sets.push({ cols: stmt.getColumnNames(), rows: [], more: false });
      }
      const set = sets.at(-1)!;
      if (set.rows.length < MAX_ROWS) set.rows.push(stmt.get([]));
      else set.more = true;
    },
  });
  const changes = Number(db.changes(true));
  const out = sets.map((s) => formatTable(s.cols, s.rows, s.more));
  if (changes || !out.length) out.push(`OK${changes ? `, ${changes} row${changes === 1 ? "" : "s"} changed` : ""}`);
  return out.join("\n\n");
}

/** Runs the request on a copy of the file; `bytes` in the answer only when a write changed it. */
export function runSqlite(sqlite3: Sqlite3Static, original: Uint8Array | null, req: SqliteRequest): SqliteAnswer {
  const write = req.write === true;
  const db = open(sqlite3, original, write);
  try {
    if (req.schema || !req.sql?.trim()) return { text: schema(db) };
    let text: string;
    try {
      text = query(db, req.sql);
    } catch (e) {
      const msg = (e as Error).message;
      throw new Error(!write && /readonly/i.test(msg) ? `${msg}. Pass write: true to change the file.` : msg, { cause: e });
    }
    // A new file is saved only once it holds something.
    if (!write || (!original && !db.selectValue("select count(*) from sqlite_schema"))) return { text };
    const bytes = sqlite3.capi.sqlite3_js_db_export(db);
    if (original?.[18] === 2 && bytes.length > 19) bytes[18] = bytes[19] = 2;
    const same = original !== null && original.length === bytes.length && original.every((b, i) => b === bytes[i]);
    return same || !bytes.length ? { text } : { text, bytes };
  } finally {
    db.close();
  }
}
