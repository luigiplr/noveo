// A site's data on publish: its database's migrations first, then (Supabase) the site's address
// on the sign-in list. Each site's database is its environment's own (a Neon branch, a Supabase
// branch or second project, src/backend/envDb.ts) or, without one, production's: then only a
// production publish migrates it, so a Preview site never changes the live database.
//
// The migrations are the app's own files (db/migrations for Neon, supabase/migrations for
// Supabase, as run_sql saves them), counted in a __migrations table on each database, as the
// tab's own Postgres counts them (src/pg/tools.ts). Each runs in a transaction with its record.
// Neon takes the SQL over its WebSocket driver (its HTTP endpoint runs one statement per request);
// Supabase over the Management API's query endpoint. Both answer a browser tab.
import { freshToken } from "@/backend/credential";
import { backends } from "@/backend/registry";
import { readLink } from "@/backend/link";
import type { BackendLink } from "@/backend/format";
import { allowListWith, alreadyThere, asTransaction, CREATE_TRACKING, dropsData, pending, TRACKING_TABLE, type MigrationFile } from "./migrationsPlan";
import { DeployError, type DeployContext, type Site, type SiteEnv } from "./types";

/** A database migrations can run on: SQL in, rows out. `script` takes several statements. */
type Db = {
  label: string;
  rows(sql: string): Promise<Record<string, unknown>[]>;
  /** Runs one migration and its record as one transaction. */
  apply(m: MigrationFile): Promise<void>;
  close(): Promise<void>;
};

/** Where an environment's site keeps its data: its own database, or production's (`shared`). */
function target(link: BackendLink, env: SiteEnv): { neonUrl?: string; supabaseRef?: string; label: string; shared: boolean } {
  const own = env === "production" ? undefined : link.envs?.[env];
  if (own?.provider === "neon") return { neonUrl: own.databaseUrl, label: `Neon branch ${own.name}`, shared: false };
  if (own?.provider === "supabase") return { supabaseRef: own.ref, label: `Supabase ${own.name}`, shared: false };
  const shared = env !== "production";
  return link.provider === "neon" ? { neonUrl: link.databaseUrl, label: `Neon ${link.name}`, shared } : { supabaseRef: link.id, label: `Supabase ${link.name}`, shared };
}

async function neonDb(url: string, label: string): Promise<Db> {
  const { Client } = await import("@neondatabase/serverless");
  const client = new Client(url);
  await client.connect();
  return {
    label,
    rows: async (sql) => (await client.query(sql)).rows as Record<string, unknown>[],
    async apply(m) {
      await client.query("begin");
      try {
        await client.query(m.text);
        await client.query(`insert into ${TRACKING_TABLE} (name) values ($1)`, [m.name]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      }
    },
    close: () => client.end().catch(() => {}),
  };
}

async function supabaseDb(ref: string, label: string): Promise<Db> {
  const [{ supabaseQuery }, token] = await Promise.all([import("@/backend/supabase"), freshToken("supabase")]);
  if (!token) throw new DeployError("Supabase isn't signed in.", "Sign in again in Project settings › Backend.");
  return {
    label,
    rows: async (sql) => ((await supabaseQuery(token, ref, sql)) as Record<string, unknown>[] | null) ?? [],
    apply: async (m) => { await supabaseQuery(token, ref, asTransaction(m)); },
    close: async () => {},
  };
}

/**
 * What a publish to the site would do to its data, for "Put it live?": the migrations its own
 * database still needs, and which of them delete data. Null when there's nothing to say (no
 * backend, no migrations, or a site that shares production's database and won't migrate it).
 */
export async function pendingFor(projectId: string, site: Site, files: MigrationFile[]): Promise<{ names: string[]; drops: string[] } | null> {
  const link = await readLink(projectId);
  if (!link || !files.length) return null;
  const t = target(link, site.env);
  if (t.shared) return null;
  const db = t.neonUrl ? await neonDb(t.neonUrl, t.label) : await supabaseDb(t.supabaseRef!, t.label);
  try {
    const exists = (await db.rows(`select to_regclass('public.${TRACKING_TABLE}') is not null as ok`))[0]?.ok === true;
    const done = exists ? (await db.rows(`select name from ${TRACKING_TABLE}`)).map((r) => String(r.name)) : [];
    const todo = pending(files, done);
    return { names: todo.map((m) => m.name), drops: todo.filter((m) => dropsData(m.text)).map((m) => m.name) };
  } finally {
    await db.close();
  }
}

/** The app's migration files for the project's backend (db/migrations or supabase/migrations). */
export async function migrationFiles(projectId: string, guest: { migrations?(dir: string): Promise<MigrationFile[]> }): Promise<MigrationFile[]> {
  const link = await readLink(projectId);
  if (!link) return [];
  const dir = backends.get(link.provider)?.sql.migrations ?? "db/migrations";
  return (await guest.migrations?.(dir).catch(() => [])) ?? [];
}

/**
 * Brings the site's database up to the app's migrations, before the new build goes live. A
 * migration fails the publish (nothing of it applied). `refuseDrops`: one that drops data stops
 * it too, until the person confirms (Promote asks first).
 */
export async function migrate(ctx: DeployContext, site: Site, opts: { refuseDrops?: boolean } = {}): Promise<void> {
  const link = await readLink(ctx.projectId);
  if (!link) {
    // Any other Postgres (Publish's database URL): the browser can't reach it, so it stays a note.
    const files = (await ctx.guest.migrations?.("db/migrations").catch(() => [])) ?? [];
    if (files.length && ctx.env.DATABASE_URL) ctx.log(`The database needs the tables from db/migrations (${files.length} file${files.length === 1 ? "" : "s"}): run the new ones in its SQL editor, in order. Link it in Project settings › Backend and Noveo runs them on publish.`, "warn");
    return;
  }
  const dir = backends.get(link.provider)?.sql.migrations ?? "db/migrations";
  const files = (await ctx.guest.migrations?.(dir).catch(() => [])) ?? [];
  if (!files.length) return;
  const t = target(link, site.env);
  if (t.shared) {
    ctx.log(`Not running migrations from a ${site.env} site on the production database. Give ${site.env} its own in Project settings › Backend, or publish production.`, "warn");
    return;
  }
  ctx.progress("Migrating", null);
  ctx.log(`Migrations on ${t.label}`, "step");
  const db = t.neonUrl ? await neonDb(t.neonUrl, t.label) : await supabaseDb(t.supabaseRef!, t.label);
  try {
    const existed = (await db.rows(`select to_regclass('public.${TRACKING_TABLE}') is not null as ok`))[0]?.ok === true;
    await db.rows(CREATE_TRACKING);
    const done = (await db.rows(`select name from ${TRACKING_TABLE}`)).map((r) => String(r.name));
    const todo = pending(files, done);
    if (!todo.length) { ctx.log(`Up to date (${done.length} applied).`); return; }
    const drops = todo.filter((m) => dropsData(m.text));
    if (opts.refuseDrops && drops.length) throw new DeployError(`${drops.map((m) => m.name).join(", ")} drop${drops.length === 1 ? "s" : ""} data.`, "Confirm it in Publish to run it.", "drops");
    for (const m of todo) {
      ctx.signal.throwIfAborted();
      try {
        await db.apply(m);
        ctx.log(`Applied ${m.name}`, "ok");
      } catch (e) {
        // A database that ran this before Noveo counted (run_sql, its SQL editor) just records it.
        if (!existed && alreadyThere(e)) {
          await db.rows(`insert into ${TRACKING_TABLE} (name) values ('${m.name.replace(/'/g, "''")}') on conflict do nothing`);
          ctx.log(`${m.name} was there already; counted it.`, "warn");
          continue;
        }
        throw new DeployError(`${m.name} failed, nothing of it was applied: ${(e as Error).message}`, "Fix the migration, then publish again. The site wasn't changed.");
      }
    }
  } finally {
    await db.close();
  }
}

/**
 * Supabase Auth only sends people back to addresses on its list: the site's goes on it (and is the
 * main address for production, while that's still the default localhost). Needs the auth scope:
 * an older sign-in is told to sign in again.
 */
export async function allowSignInUrl(ctx: DeployContext, site: Site, url: string): Promise<void> {
  const link = await readLink(ctx.projectId);
  if (link?.provider !== "supabase" || !url.startsWith("https://")) return;
  const own = site.env === "production" ? undefined : link.envs?.[site.env];
  const ref = own?.provider === "supabase" ? own.ref : link.id;
  const token = await freshToken("supabase").catch(() => "");
  if (!token) return;
  const { supabaseAuthConfig, setSupabaseAuthConfig } = await import("@/backend/supabase");
  let config: { site_url?: string | null; uri_allow_list?: string | null };
  try {
    config = await supabaseAuthConfig(token, ref);
  } catch (e) {
    if (/403|scope|permission|forbidden/i.test((e as Error).message)) throw new Error("Sign in to Supabase again (Project settings › Backend) so Noveo can add it", { cause: e });
    throw e;
  }
  const list = allowListWith(config.uri_allow_list, url);
  const siteUrl = site.env === "production" && (!config.site_url || /localhost/.test(config.site_url)) ? url : null;
  if (!list && !siteUrl) return;
  await setSupabaseAuthConfig(token, ref, { ...(list ? { uri_allow_list: list } : {}), ...(siteUrl ? { site_url: siteUrl } : {}) });
  ctx.log(`Supabase sign-in now returns to ${url.replace(/^https:\/\//, "")}.`, "ok");
}

/**
 * Supabase's other parts go out with the site, to the same project its migrations ran on: the
 * Edge Functions in supabase/functions (Supabase bundles each) and the Storage buckets in
 * supabase/config.toml (made through the database, as the sign-in can't write Storage).
 * A failure is a warning: the site still publishes.
 */
export async function shipSupabase(ctx: DeployContext, site: Site): Promise<void> {
  const link = await readLink(ctx.projectId);
  if (link?.provider !== "supabase") return;
  const t = target(link, site.env);
  if (t.shared || !t.supabaseRef) return;
  const files = (await ctx.guest.folder?.("supabase").catch(() => [])) ?? [];
  const config = files.find((f) => f.path === "supabase/config.toml")?.text ?? "";
  const { bucketsOf, bucketsSql, functionsOf } = await import("./migrationsPlan");
  const buckets = bucketsOf(config);
  const fns = functionsOf(files);
  if (!buckets.length && !fns.length) return;
  const token = await freshToken("supabase").catch(() => "");
  if (!token) { ctx.log("Supabase isn't signed in: its functions and buckets didn't go out.", "warn"); return; }
  const sb = await import("@/backend/supabase");
  if (buckets.length) {
    try {
      await sb.supabaseQuery(token, t.supabaseRef, bucketsSql(buckets));
      ctx.log(`Storage: ${buckets.map((b) => b.name).join(", ")}`, "ok");
    } catch (e) { ctx.log(`Storage buckets didn't go out: ${(e as Error).message}`, "warn"); }
  }
  const enc = new TextEncoder();
  for (const fn of fns) {
    ctx.progress(`Deploying ${fn.slug}`, null);
    try {
      await sb.deploySupabaseFunction(token, t.supabaseRef, fn.slug, fn.files.map((f) => ({ path: f.path, bytes: enc.encode(f.text) })), fn.entry);
      ctx.log(`Edge Function ${fn.slug} is live.`, "ok");
    } catch (e) {
      const m = (e as Error).message;
      ctx.log(`Edge Function ${fn.slug} didn't go out: ${m}${/403|scope|forbidden/i.test(m) ? " Sign in to Supabase again (Project settings › Backend)." : ""}`, "warn");
    }
  }
}
