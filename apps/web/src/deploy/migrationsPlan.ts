// Migrations on publish, the pure parts: which files a database still needs, which ones drop
// data, how a failure reads, and Supabase Auth's address list. Import-free, so
// scripts/deploy-migrations.test.mjs runs it in node. The runs themselves are in ./data.ts.

export type MigrationFile = { name: string; text: string };

/** The table every database keeps its applied migrations in: the same one the tab's Postgres uses (src/pg/tools.ts). */
export const TRACKING_TABLE = "__migrations";
export const CREATE_TRACKING = `create table if not exists ${TRACKING_TABLE} (name text primary key, applied_at timestamptz not null default now())`;

/** The files not applied yet, in name order (their timestamps). */
export function pending(files: MigrationFile[], done: Iterable<string>): MigrationFile[] {
  const seen = new Set(done);
  return files.filter((f) => /\.sql$/i.test(f.name) && !seen.has(f.name)).sort((a, b) => a.name.localeCompare(b.name));
}

/** SQL with its comments and string literals blanked, so keywords in them don't count. */
const code = (sql: string) => sql.replace(/--[^\n]*/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/'(?:[^']|'')*'/g, "''");

/** Whether a migration can lose data: dropping a table, schema or column, or truncating. */
export const dropsData = (sql: string) => /\b(drop\s+(table|schema|column)|alter\s+table\b[^;]*\bdrop\b(?!\s+(default|not\s+null|constraint|identity))|truncate)\b/i.test(code(sql));

/**
 * A failure that only says the thing is already there (Postgres 42P07 duplicate table, 42701
 * column, 42710 object, 42P06 schema, 42723 function). On a database that had no tracking table
 * yet, it means the migration ran before Noveo kept count: it is marked done instead of failing.
 */
export function alreadyThere(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === "string") return ["42P07", "42701", "42710", "42P06", "42723"].includes(code);
  return /already exists/i.test((e as Error)?.message ?? String(e));
}

/** One migration and its record as one transaction, for an API that takes a script (Supabase's query endpoint). */
export function asTransaction(m: MigrationFile): string {
  const name = m.name.replace(/'/g, "''");
  return `begin;\n${m.text.trim().replace(/;?\s*$/, ";")}\ninsert into ${TRACKING_TABLE} (name) values ('${name}');\ncommit;`;
}

/** Supabase Auth's redirect list with a site added (`https://x/**`), or null when it's there already. */
export function allowListWith(list: string | undefined | null, url: string): string | null {
  const entry = `${url.replace(/\/+$/, "")}/**`;
  const items = (list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (items.includes(entry) || items.includes(url)) return null;
  return [...items, entry].join(",");
}

/** Supabase's config.toml buckets (`[storage.buckets.avatars]` with `public = true`), the part a publish creates. */
export function bucketsOf(toml: string): { name: string; public: boolean }[] {
  const out: { name: string; public: boolean }[] = [];
  let cur: { name: string; public: boolean } | null = null;
  for (const raw of toml.split("\n")) {
    const line = raw.replace(/#.*$/, "").trim();
    const head = /^\[storage\.buckets\.([A-Za-z0-9_-]+)\]$/.exec(line);
    if (head) { cur = { name: head[1]!, public: false }; out.push(cur); continue; }
    if (line.startsWith("[")) { cur = null; continue; }
    const pub = /^public\s*=\s*(true|false)$/.exec(line);
    if (cur && pub) cur.public = pub[1] === "true";
  }
  return out;
}

/** The SQL that makes (or updates) those buckets, through the database (the OAuth sign-in can't write Storage). */
export const bucketsSql = (buckets: { name: string; public: boolean }[]) =>
  buckets.map((b) => `insert into storage.buckets (id, name, public) values ('${b.name}', '${b.name}', ${b.public}) on conflict (id) do update set public = excluded.public;`).join("\n");

/** supabase/functions/<slug>/… grouped by function, each with the shared folder (`_shared`), and its entry. */
export function functionsOf(files: { path: string; text: string }[]): { slug: string; entry: string; files: { path: string; text: string }[] }[] {
  const shared = files.filter((f) => /^supabase\/functions\/_[^/]+\//.test(f.path));
  const slugs = [...new Set(files.map((f) => /^supabase\/functions\/([A-Za-z][\w-]*)\//.exec(f.path)?.[1]).filter((s): s is string => !!s))].sort();
  return slugs.flatMap((slug) => {
    const own = files.filter((f) => f.path.startsWith(`supabase/functions/${slug}/`));
    const entry = own.find((f) => /\/index\.(ts|js|tsx|mjs)$/.test(f.path) && f.path.split("/").length === 4)?.path;
    return entry ? [{ slug, entry, files: [...own, ...shared] }] : [];
  });
}
