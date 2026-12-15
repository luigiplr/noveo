// What query_data and query_sqlite (src/tools/data.ts) share: which project files a query names,
// and its rows as a compact table for the model. Pure, so scripts/data-tools.test.mjs runs it.

export const MAX_ROWS = 200;
/** One file DuckDB or SQLite may load into the tab's memory. */
export const MAX_FILE_BYTES = 256 * 2 ** 20;

const DATA_FILE = /\.(csv|tsv|json|ndjson|jsonl|parquet)$/i;

/** A project path as the guest wants it: relative to the app, never above it. */
export function appRelative(path: string): string {
  const clean = path.trim().replace(/^\/+/, "").replace(/^home\/user\/app(\/|$)/, "").replace(/^(\.\/)+/, "");
  if (!clean || clean.split("/").includes("..")) throw new Error(`${path}: paths stay inside the app.`);
  return clean;
}

/** The data files a DuckDB query names in quotes ('sales.csv', read_parquet("data/x.parquet")), each once. */
export function dataFilesIn(sql: string): string[] {
  const found = new Set<string>();
  for (const m of sql.matchAll(/'((?:[^']|'')*)'|"((?:[^"]|"")*)"/g)) {
    const name = (m[1] ?? m[2] ?? "").replace(/''|""/g, (q) => q[0]!);
    if (DATA_FILE.test(name) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(name) && !/[*?[]/.test(name)) found.add(name);
  }
  return [...found];
}

/** One value as a short line of text. */
export function cell(v: unknown): string {
  const s =
    v === null || v === undefined ? "null"
    : v instanceof Date ? v.toISOString()
    : v instanceof Uint8Array ? `<blob ${v.length} bytes>`
    : typeof v === "object" ? JSON.stringify(v, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))
    : String(v);
  return s.replace(/\s+/g, " ").slice(0, 200);
}

/** Rows under their column names, at most MAX_ROWS of them; `more` says rows were left out. */
export function formatTable(columns: string[], rows: unknown[][], more = false): string {
  if (!rows.length) return `${columns.join(" | ")}\n(no rows)`;
  const lines = rows.slice(0, MAX_ROWS).map((r) => r.map(cell).join(" | "));
  const n = Math.min(rows.length, MAX_ROWS);
  const left = more || rows.length > MAX_ROWS;
  return [columns.join(" | "), ...lines, left ? `(first ${n} rows; add a LIMIT or aggregate for the rest)` : `(${n} row${n === 1 ? "" : "s"})`].join("\n");
}
