// The agent's tools for data files in the project, run in the tab: query_data (DuckDB-Wasm over
// CSV, JSON and Parquet, src/data/duckdb.ts) and query_sqlite (SQLite Wasm on a .db file,
// src/data/sqlite.ts). Both engines load on first use; the files come from the guest as bytes.
import type { HostTool } from "./types";
import { guestExec, writeFile } from "@/linux";
import { appRelative, dataFilesIn, MAX_FILE_BYTES } from "@/data/table";

/** A project file's bytes, or null when there is none. */
async function readBytes(path: string): Promise<Uint8Array | null> {
  const r = await guestExec("head", ["-c", String(MAX_FILE_BYTES + 1), "--", appRelative(path)], { timeoutMs: 120_000 });
  if (r.exitCode !== 0) return null;
  if (r.stdout.length > MAX_FILE_BYTES) throw new Error(`${path} is over ${MAX_FILE_BYTES / 2 ** 20} MiB.`);
  return r.stdout;
}

export function dataTools(changed: (path: string) => void): HostTool[] {
  return [
    {
      name: "query_data",
      description: "Runs one DuckDB SQL statement over the project's CSV, TSV, JSON, NDJSON or Parquet files, in the tab. Name each file as a quoted path from the app root (select * from 'data/sales.csv', read_csv('a.tsv')). Returns up to 200 rows and the column types. Read-only.",
      idempotent: true,
      inputSchema: {
        type: "object",
        properties: {
          sql: { type: "string" },
          files: { type: "array", items: { type: "string" }, description: "More files to load, for names the SQL doesn't quote with a data extension." },
        },
        required: ["sql"],
      },
      async execute({ sql, files }: { sql: string; files?: string[] }) {
        const text = String(sql ?? "");
        const names = [...new Set([...dataFilesIn(text), ...(Array.isArray(files) ? files.map(String) : [])])];
        if (!names.length) throw new Error("Name a data file in the SQL as a quoted path, e.g. select * from 'data/sales.csv'.");
        const loaded = new Map<string, Uint8Array>();
        for (const name of names) {
          const bytes = await readBytes(name);
          if (!bytes) throw new Error(`No file at ${name}.`);
          loaded.set(name, bytes);
        }
        const { queryFiles } = await import("@/data/duckdb");
        return queryFiles(text, loaded);
      },
    },
    {
      name: "query_sqlite",
      description: "Runs SQL on a SQLite file in the project (.db, .sqlite, .sqlite3), in the tab. schema: true lists its tables and columns. Read-only unless write is true, which saves the changed file (and creates a missing one). Returns up to 200 rows per statement.",
      idempotent: false,
      writes: true,
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "From the app root, e.g. data/app.db." },
          sql: { type: "string" },
          schema: { type: "boolean", description: "List the tables and columns instead." },
          write: { type: "boolean", description: "Allow writes. Default false." },
        },
        required: ["path"],
      },
      async execute({ path, sql, schema, write }: { path: string; sql?: string; schema?: boolean; write?: boolean }) {
        const rel = appRelative(String(path ?? ""));
        const bytes = await readBytes(rel);
        if (!bytes && write !== true) throw new Error(`No file at ${rel}.`);
        const [{ loadSqlite }, { runSqlite }] = await Promise.all([import("@/data/sqliteWasm"), import("@/data/sqlite")]);
        const answer = runSqlite(await loadSqlite(), bytes, { sql, schema: schema === true, write: write === true });
        if (!answer.bytes) return answer.text;
        await writeFile(rel, answer.bytes);
        changed(rel);
        return `${answer.text}\nSaved ${rel}.`;
      },
    },
  ];
}
