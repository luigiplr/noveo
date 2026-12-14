// The connected Supabase project's database, through the Management API the Backend card
// already uses (src/backend/supabase.ts). The anon key ships in the browser by design, so
// what protects the data is row-level security (RLS). Checked here, on the public schema:
// - tables with RLS off that the anon or authenticated role can reach (Supabase grants both
//   by default), which means anyone with the anon key can read or change every row;
// - policies that let a write through for everyone (USING or WITH CHECK that is just true);
// - Supabase's own security advisor (its Splinter lints), for the rest at ERROR level.
// Pure apart from the calls it's given, for `node --test`.
import type { Finding } from "./types";

export const TABLES_SQL = `select c.relname as name, c.relrowsecurity as rls,
  has_table_privilege('anon', c.oid, 'SELECT') as anon_read,
  has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE') as anon_write,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') as signed_in
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
order by 1`;

export const POLICIES_SQL = `select tablename as table, policyname as name, cmd, roles::text[] as roles, qual, with_check, permissive
from pg_policies where schemaname = 'public' order by 1, 2`;

type TableRow = { name: string; rls: boolean; anon_read: boolean; anon_write: boolean; signed_in: boolean };
type PolicyRow = { table: string; name: string; cmd: string; roles: string[] | string; qual: string | null; with_check: string | null; permissive: string };
export type Lint = { name: string; title?: string; level: "ERROR" | "WARN" | "INFO"; categories?: string[]; detail?: string; remediation?: string; metadata?: { schema?: string; name?: string; type?: string } };

const isTrue = (expr: string | null) => expr !== null && /^\(*\s*true\s*\)*$/i.test(expr.trim());
const rolesOf = (r: string[] | string) => (Array.isArray(r) ? r : String(r).replace(/^\{|\}$/g, "").split(",")).map((s) => s.trim().replace(/^"|"$/g, ""));

export function tableFindings(rows: TableRow[]): Finding[] {
  return rows.filter((t) => !t.rls && (t.anon_read || t.anon_write || t.signed_in)).map((t): Finding => ({
    check: "supabase", level: "must",
    title: t.anon_write || t.anon_read ? `Anyone can ${t.anon_write ? "read and change" : "read"} the ${t.name} table` : `Any signed-in user can reach every row in ${t.name}`,
    detail: t.anon_write || t.anon_read
      ? `Row-level security is off on public.${t.name}, and the anon key the browser uses can ${t.anon_write ? "read, change and delete every row" : "read every row"}.`
      : `Row-level security is off on public.${t.name}, so anyone who signs up can read and change other people's rows.`,
    fix: `Turn on row-level security for public.${t.name} with run_sql (alter table public.${t.name} enable row level security;) and add policies so people reach only their own rows, saved as a migration.`,
  }));
}

export function policyFindings(rows: PolicyRow[]): Finding[] {
  const out: Finding[] = [];
  for (const p of rows) {
    if (p.permissive && !/^permissive$/i.test(p.permissive)) continue; // restrictive policies only narrow
    const roles = rolesOf(p.roles);
    const everyone = roles.some((r) => r === "public" || r === "anon");
    const signedIn = roles.includes("authenticated");
    if (!everyone && !signedIn) continue;
    const cmd = p.cmd.toUpperCase();
    const open = cmd === "INSERT" ? isTrue(p.with_check) : cmd === "SELECT" ? isTrue(p.qual) : isTrue(p.qual) && (p.with_check === null || isTrue(p.with_check));
    if (!open) continue;
    const who = everyone ? "Anyone" : "Any signed-in user";
    const what = cmd === "SELECT" ? "read every row" : cmd === "INSERT" ? "add rows" : cmd === "UPDATE" ? "change any row" : cmd === "DELETE" ? "delete any row" : "read, change and delete any row";
    const write = cmd !== "SELECT";
    out.push({
      check: "supabase",
      level: write ? (everyone && cmd !== "INSERT" ? "must" : "should") : "note",
      title: `${who} can ${what} in ${p.table}`,
      detail: `The policy "${p.name}" on public.${p.table} allows it with a condition that is always true.${write ? "" : " That's fine for public content."}`,
      fix: `Replace the policy "${p.name}" on public.${p.table} with one that checks ownership, for example using (auth.uid() = user_id), with run_sql, saved as a migration.`,
    });
  }
  return out;
}

/** Supabase's advisor, at ERROR level, minus what the queries above already cover. */
export function lintFindings(lints: Lint[]): Finding[] {
  const covered = new Set(["rls_disabled_in_public", "policy_exists_rls_disabled"]);
  return lints
    .filter((l) => l.level === "ERROR" && (l.categories ?? ["SECURITY"]).includes("SECURITY") && !covered.has(l.name))
    .map((l): Finding => ({
      check: "supabase", level: "must",
      title: l.title ?? l.name.replace(/_/g, " "),
      detail: (l.detail ?? "Supabase's security advisor flags this.").replace(/\\`/g, "`"),
      fix: `Fix the Supabase advisor's "${l.name}" finding${l.metadata?.name ? ` on ${l.metadata.schema ? `${l.metadata.schema}.` : ""}${l.metadata.name}` : ""} with run_sql, saved as a migration.${l.remediation ? ` Supabase's guide: ${l.remediation}` : ""}`,
    }));
}

/** All of it, for one project. `lints` may fail (the advisor endpoint is marked experimental). */
export async function supabaseFindings(query: (sql: string) => Promise<unknown>, lints: () => Promise<Lint[]>): Promise<{ findings: Finding[]; advisor: boolean }> {
  const [tables, policies] = await Promise.all([query(TABLES_SQL), query(POLICIES_SQL)]);
  let advisor = true;
  const extra = await lints().then(lintFindings, () => { advisor = false; return []; });
  const findings = [...tableFindings((tables ?? []) as TableRow[]), ...policyFindings((policies ?? []) as PolicyRow[]), ...extra];
  return { findings, advisor };
}

