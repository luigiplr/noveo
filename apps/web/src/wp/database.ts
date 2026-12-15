// The open WordPress site's database, for the Database view (components/factory/wp/DatabaseView.tsx).
// Every call is a short PHP script run by the site's own PHP in the WordPress host, through
// WordPress's $wpdb: queries are MySQL, as the site sees them, and the SQLite driver underneath
// keeps its own bookkeeping in step. Input reaches PHP as base64'd JSON, never spliced into code.
import { useSyncExternalStore } from "react";
import { runPhp } from "./host";

export type Column = { name: string; type: string; nullable: boolean; key: string; default: string | null; extra: string };
export type Table = { name: string; rows: number };
/** A cell: MySQL sends every value as text, or null. */
export type Cell = string | null;
export type Rows = { columns: string[]; rows: Cell[][] };
export type QueryResult = (Rows & { truncated: boolean }) | { affected: number; insertId: number };

/** Rows returned by a typed query at most; a SELECT without LIMIT on a big table stays usable. */
const QUERY_CAP = 1000;

const PHP = `global $wpdb;
$in = json_decode(base64_decode($argv_b64), true);
$wpdb->suppress_errors(true);
$wpdb->show_errors = false;
$tables = $wpdb->get_col('SHOW TABLES');
function noveo_table($t, $tables) { if (!in_array($t, $tables, true)) throw new Exception('No table named ' . $t); return '\`' . str_replace('\`', '\`\`', $t) . '\`'; }
function noveo_fail($wpdb) { throw new Exception($wpdb->last_error ?: 'The database refused that'); }
function noveo_col($c) { return '\`' . str_replace('\`', '\`\`', $c) . '\`'; }
// A search across every column (as text), and/or one column equal to a value (or NULL).
function noveo_where($wpdb, $cols, $in) {
  $w = array();
  if (isset($in['search']) && $in['search'] !== '') {
    $like = '%' . $wpdb->esc_like($in['search']) . '%';
    $any = array();
    foreach ($cols as $c) $any[] = $wpdb->prepare(noveo_col($c) . ' LIKE %s', $like);
    $w[] = '(' . implode(' OR ', $any) . ')';
  }
  if (!empty($in['eq']) && in_array($in['eq']['col'], $cols, true)) {
    $w[] = $in['eq']['value'] === null ? noveo_col($in['eq']['col']) . ' IS NULL' : $wpdb->prepare(noveo_col($in['eq']['col']) . ' = %s', $in['eq']['value']);
  }
  return $w ? ' WHERE ' . implode(' AND ', $w) : '';
}
function noveo_rows($rows) { $cols = $rows ? array_keys($rows[0]) : array(); return array('columns' => $cols, 'rows' => array_map('array_values', $rows)); }
try {
  switch ($in['op']) {
    case 'tables':
      $out = array();
      foreach ($tables as $t) $out[] = array('name' => $t, 'rows' => (int) $wpdb->get_var('SELECT COUNT(*) FROM ' . noveo_table($t, $tables)));
      break;
    case 'columns':
      $out = array();
      foreach ((array) $wpdb->get_results('DESCRIBE ' . noveo_table($in['table'], $tables), ARRAY_A) as $c) $out[] = array('name' => $c['Field'], 'type' => $c['Type'], 'nullable' => $c['Null'] === 'YES', 'key' => (string) $c['Key'], 'default' => $c['Default'], 'extra' => (string) $c['Extra']);
      break;
    case 'browse':
      $t = noveo_table($in['table'], $tables);
      $cols = $wpdb->get_col('DESCRIBE ' . $t);
      $where = noveo_where($wpdb, $cols, $in);
      $order = '';
      if (!empty($in['sort']) && in_array($in['sort'], $cols, true)) $order = ' ORDER BY ' . noveo_col($in['sort']) . ($in['desc'] ? ' DESC' : ' ASC');
      $rows = $wpdb->get_results('SELECT * FROM ' . $t . $where . $order . ' LIMIT ' . (int) $in['limit'] . ' OFFSET ' . (int) $in['offset'], ARRAY_A);
      if ($rows === null && $wpdb->last_error) noveo_fail($wpdb);
      $out = noveo_rows((array) $rows);
      if (!$out['columns']) $out['columns'] = $cols;
      $out['total'] = (int) $wpdb->get_var('SELECT COUNT(*) FROM ' . $t . $where);
      break;
    case 'query':
      $r = $wpdb->query($in['sql']);
      if ($r === false) noveo_fail($wpdb);
      if (preg_match('/^\\s*(SELECT|SHOW|DESCRIBE|DESC|EXPLAIN|PRAGMA|WITH)\\b/i', $in['sql'])) {
        $rows = array_map(function ($r) { return (array) $r; }, (array) $wpdb->last_result);
        $out = noveo_rows(array_slice($rows, 0, ${QUERY_CAP}));
        if (!$out['columns'] && method_exists($wpdb, 'get_col_info')) $out['columns'] = array_values(array_filter((array) @$wpdb->get_col_info('name')));
        $out['truncated'] = count($rows) > ${QUERY_CAP};
      } else {
        $out = array('affected' => (int) $r, 'insertId' => (int) $wpdb->insert_id);
      }
      break;
    case 'insert':
      noveo_table($in['table'], $tables);
      if ($wpdb->insert($in['table'], $in['values']) === false) noveo_fail($wpdb);
      $out = array('insertId' => (int) $wpdb->insert_id);
      break;
    case 'update':
      noveo_table($in['table'], $tables);
      if ($wpdb->update($in['table'], $in['values'], $in['key']) === false) noveo_fail($wpdb);
      $out = true;
      break;
    case 'delete':
      noveo_table($in['table'], $tables);
      $out = 0;
      foreach ($in['keys'] as $k) { $n = $wpdb->delete($in['table'], $k); if ($n === false) noveo_fail($wpdb); $out += $n; }
      break;
    case 'empty':
      if ($wpdb->query('DELETE FROM ' . noveo_table($in['table'], $tables)) === false) noveo_fail($wpdb);
      $out = true;
      break;
    case 'drop':
      if ($wpdb->query('DROP TABLE ' . noveo_table($in['table'], $tables)) === false) noveo_fail($wpdb);
      $out = true;
      break;
    case 'dump':
      // A table's CREATE statement (when the driver can say it) and every row, for an export.
      $t = noveo_table($in['table'], $tables);
      $create = $wpdb->get_row('SHOW CREATE TABLE ' . $t, ARRAY_N);
      $rows = $wpdb->get_results('SELECT * FROM ' . $t, ARRAY_A);
      if ($rows === null && $wpdb->last_error) noveo_fail($wpdb);
      $out = noveo_rows((array) $rows);
      if (!$out['columns']) $out['columns'] = $wpdb->get_col('DESCRIBE ' . $t);
      $out['create'] = $create[1] ?? null;
      break;
    default: throw new Exception('Unknown operation');
  }
  $res = array('ok' => $out);
} catch (Throwable $e) {
  $res = array('error' => $e->getMessage());
}
echo "\\n" . json_encode($res, JSON_INVALID_UTF8_SUBSTITUTE | JSON_PARTIAL_OUTPUT_ON_ERROR);`;

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function call<T>(input: Record<string, unknown>): Promise<T> {
  const r = await runPhp(`$argv_b64 = '${b64(JSON.stringify(input))}';\n${PHP}`);
  const last = r.text.trim().split("\n").pop() ?? "";
  let res: { ok?: T; error?: string };
  try { res = JSON.parse(last) as typeof res; } catch { throw new Error((r.errors || r.text).trim().slice(-300) || "The database didn't answer"); }
  if (res.error !== undefined) throw new Error(res.error);
  return res.ok as T;
}

export const listTables = () => call<Table[]>({ op: "tables" });
export const listColumns = (table: string) => call<Column[]>({ op: "columns", table });
/** Narrows a table's rows: `search` finds text in any column, `eq` one column equal to a value (null: IS NULL). */
export type RowFilter = { search?: string; eq?: { col: string; value: Cell } };
export const browse = (table: string, o: { limit: number; offset: number; sort?: string; desc?: boolean } & RowFilter) =>
  call<Rows & { total: number }>({ op: "browse", table, ...o });
export const runQuery = (sql: string) => call<QueryResult>({ op: "query", sql });
export const insertRow = (table: string, values: Record<string, Cell>) => call<{ insertId: number }>({ op: "insert", table, values });
export const updateRow = (table: string, key: Record<string, Cell>, values: Record<string, Cell>) => call<true>({ op: "update", table, key, values });
export const deleteRows = (table: string, keys: Record<string, Cell>[]) => call<number>({ op: "delete", table, keys });
export const emptyTable = (table: string) => call<true>({ op: "empty", table });
export const dropTable = (table: string) => call<true>({ op: "drop", table });

/** A table as a file: CSV, or SQL (its CREATE statement and INSERTs). */
export async function exportTable(table: string, format: "csv" | "sql"): Promise<Blob> {
  const d = await call<Rows & { create: string | null }>({ op: "dump", table });
  if (format === "csv") {
    const cell = (v: Cell) => (v === null ? "" : /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [d.columns.map(cell).join(","), ...d.rows.map((r) => r.map(cell).join(","))];
    return new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv" });
  }
  const id = (n: string) => "`" + n.replace(/`/g, "``") + "`";
  const lit = (v: Cell) => (v === null ? "NULL" : `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\0/g, "\\0")}'`);
  const out = [`-- ${table}, exported by Noveo`, ""];
  if (d.create) out.push(`DROP TABLE IF EXISTS ${id(table)};`, `${d.create};`, "");
  const cols = d.columns.map(id).join(", ");
  // 100 rows per INSERT keeps each statement a sensible size.
  for (let i = 0; i < d.rows.length; i += 100) {
    out.push(`INSERT INTO ${id(table)} (${cols}) VALUES\n${d.rows.slice(i, i + 100).map((r) => `(${r.map(lit).join(", ")})`).join(",\n")};`);
  }
  return new Blob([out.join("\n") + "\n"], { type: "application/sql" });
}

// --- whether the Database view is showing, for the open project ------------------------------
let shownFor: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

/** Shows the Database view over the site for `project`, or hides it (null). */
export function showDatabase(project: string | null) {
  if (shownFor === project) return;
  shownFor = project;
  for (const l of listeners) l();
}
/** Whether the Database view is showing for `project`. */
export function useDatabaseShown(project: string | null | undefined): boolean {
  return useSyncExternalStore(subscribe, () => !!project && shownFor === project);
}
