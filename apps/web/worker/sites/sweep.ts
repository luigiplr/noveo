// Hosting's cleanup, on the Worker's hourly cron (wrangler.jsonc triggers, worker/index.ts). Two jobs:
//
//   inactive free sites  one that hasn't changed in INACTIVE_MONTHS (./plan.ts) comes down: its
//                        pointer, its D1 row and, for a server site, its Worker. Its owner gets
//                        one email WARN_DAYS before. Pro sites never expire.
//   unused files         R2 keeps what ./unused.ts says is needed. A sweep marks the files each
//                        kept manifest names (D1 "siteBlobMark") and deletes manifests no longer
//                        kept, then lists blobs/ and deletes the unmarked ones past the grace
//                        period, then prunes the old marks. At most once a day.
//
// Each run stays within a Worker's limits (BUDGET calls to R2, D1, KV and Cloudflare's API) and
// picks up where the last stopped: the sweep's state is one KV key.
import type { AccountsEnv } from "../auth";
import type { EmailEnv } from "../auth/email";
import type { EntitlementEnv } from "../billing/entitlement";
import type { D1, SitesEnv } from "./bindings";
import { expiresAt, INACTIVE_MONTHS, siteFate, WARN_DAYS } from "./plan.ts";
import { deleteScript } from "./platform.ts";
import { scriptName, siteKey, type SitePointer, type StaticManifest } from "./registry.ts";
import { BLOB_GRACE_MS, parseManifestKey, splitVersions, unusedBlobs } from "./unused.ts";

type Env = AccountsEnv & SitesEnv & EntitlementEnv & EmailEnv;

const DAY = 86_400_000;
/**
 * Calls one run may make. A Worker on the paid plan gets 1,000 subrequests and 1,000 D1 queries
 * per invocation, and this runs on its own cron (apart from the anonymous-account cleanup).
 */
const BUDGET = 600;
/** Inactive sites handled per run (an email, or up to three deletes, each). */
const EXPIRE_BATCH = 25;
/** Sites whose manifests one R2 list hands to the mark phase. */
const SITES_PER_LIST = 20;
/** Hashes per D1 query (a JSON array in one bound value, for json_each). */
const HASHES_PER_QUERY = 1000;
/** Sites changed during a sweep, rechecked per run before blobs are deleted. */
const RECHECK_BATCH = 50;
const STATE_KEY = "cleanup:sites";

/** Where the sweep is. `gen`: when it started, the mark rows' generation. */
type SweepState =
  | { phase: "idle"; last: number }
  | { phase: "mark"; gen: number; after: string }
  | { phase: "sweep"; gen: number; after: string; checked: number }
  | { phase: "prune"; gen: number };

class Budget {
  private left: number;
  constructor(left: number) { this.left = left; }
  spend(n = 1) { this.left -= n; }
  get spent() { return this.left <= 0; }
  has(n: number) { return this.left >= n; }
}

const dbOf = (env: Env) => env.DB as unknown as D1;
const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

// --- inactive free sites ---------------------------------------------------------------------

type OldSite = { name: string; userId: string; kind: string | null; updatedAt: number; warnedAt: number | null; email: string | null };

/** Warns and takes down inactive free sites, a batch a run. */
async function expireInactive(env: Env, now: number, budget: Budget) {
  // Everyone has Pro (HOSTING_FOR_ALL, local testing): nothing expires.
  if (env.HOSTING_FOR_ALL === "1") return;
  const db = dbOf(env);
  // Changed before this, a site is due for its warning (siteFate decides exactly).
  const soon = new Date(now + WARN_DAYS * DAY);
  soon.setUTCMonth(soon.getUTCMonth() - INACTIVE_MONTHS);
  // Pro owners' sites never expire: the same subscription check as billing/entitlement.ts hasPro,
  // in SQL so they don't fill every batch. Sites warned less than WARN_DAYS ago wait, also in SQL.
  const pro = env.PRO_LIVE === "1" ? `and not exists (select 1 from "subscription" b where b."referenceId" = s."userId" and b."status" in ('active', 'trialing'))` : "";
  budget.spend();
  const { results } = await db.prepare(
    `select s."name", s."userId", s."kind", s."updatedAt", s."warnedAt", u."email" from "site" s join "user" u on u."id" = s."userId"
     where s."updatedAt" < ? and (s."warnedAt" is null or s."warnedAt" < s."updatedAt" or s."warnedAt" <= ?) ${pro}
     order by s."updatedAt" limit ?`,
  ).bind(soon.getTime(), now - WARN_DAYS * DAY, EXPIRE_BATCH).all<OldSite>();
  for (const site of results) {
    if (!budget.has(4)) return;
    const fate = siteFate(site, now);
    if (fate === "warn") {
      budget.spend(2);
      await warn(env, site, now);
      // Only if it hasn't been published meanwhile (a publish clears warnedAt and moves updatedAt).
      await db.prepare(`update "site" set "warnedAt" = ? where "name" = ? and "updatedAt" = ?`).bind(now, site.name, site.updatedAt).run();
    } else if (fate === "expire") {
      budget.spend(3);
      const gone = await db.prepare(`delete from "site" where "name" = ? and "updatedAt" = ?`).bind(site.name, site.updatedAt).run();
      if (!gone.meta?.changes) continue;
      await env.SITES_KV!.delete(siteKey(site.name));
      if (site.kind === "worker") await deleteScript(env, scriptName(site.name));
      // Its manifests go with the next sweep: a site without a row keeps only versions another site serves.
      console.info(`[sites] ${site.name} came down after ${INACTIVE_MONTHS} months without a publish`);
    }
  }
}

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The one email before a free site comes down. Without the EMAIL binding (local dev) it goes to the log. */
async function warn(env: Env, site: OldSite, now: number) {
  const host = `${site.name}.${env.SITES_DOMAIN ?? "noveo.site"}`;
  const when = day(expiresAt(site.updatedAt, now));
  const subject = `${host} comes down on ${when}`;
  const text =
    `Your free site ${host} hasn't been published for ${INACTIVE_MONTHS} months, so it comes down on ${when}.\n\n` +
    `To keep it, publish it again from Noveo before then. If you don't need it, there's nothing to do.\n` +
    (env.PRO_LIVE === "1" ? `\nSites on Pro stay up however long they go without a publish.\n` : "");
  if (!env.EMAIL || !site.email) {
    console.info(`[sites] no email sent for ${site.name}: ${env.EMAIL ? "the owner has no address" : "no EMAIL binding"}`);
    return;
  }
  try {
    await env.EMAIL.send({ to: site.email, from: { email: env.EMAIL_FROM ?? "hello@noveo.dev", name: "Noveo" }, subject, text });
  } catch (e) {
    // Sent once: a failure is logged, not retried every hour. The site still waits WARN_DAYS.
    console.error(`[sites] the warning for ${site.name} didn't send: ${(e as { code?: string }).code ?? (e as Error).message}`);
  }
}

// --- unused files ------------------------------------------------------------------------------

/** Marks the files these manifests name as kept, in this sweep's generation. */
async function mark(env: Env, gen: number, hashes: Iterable<string>, budget: Budget) {
  for (const part of chunks([...new Set(hashes)], HASHES_PER_QUERY)) {
    budget.spend();
    await dbOf(env).prepare(`insert into "siteBlobMark" ("hash", "gen") select value, ? from json_each(?) where true on conflict ("hash") do update set "gen" = excluded."gen"`).bind(gen, JSON.stringify(part)).run();
  }
}

async function manifestHashes(env: Env, key: string, budget: Budget): Promise<string[]> {
  budget.spend();
  const obj = await env.SITES_BUCKET!.get(key);
  if (!obj) return [];
  const m = await obj.json<StaticManifest>();
  return Object.values(m.files ?? {}).map((f) => f.hash);
}

/** One site's manifests (`manifests/<name>/`): the kept ones marked, the others deleted. */
async function markSite(env: Env, gen: number, prefix: string, budget: Budget) {
  const name = prefix.slice("manifests/".length, -1);
  const versions: string[] = [];
  let cursor: string | undefined;
  do {
    budget.spend();
    const page = await env.SITES_BUCKET!.list({ prefix, cursor, limit: 1000 });
    for (const o of page.objects) {
      const parsed = parseManifestKey(o.key);
      if (parsed?.name === name) versions.push(parsed.version);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  // Whether the site is still there, and which of these versions some site serves now (a promote serves another site's).
  budget.spend();
  const { results } = await dbOf(env).prepare(`select "name", "version" from "site" where "name" = ? or ("kind" = 'static' and "version" in (select value from json_each(?)))`).bind(name, JSON.stringify(versions)).all<{ name: string; version: string | null }>();
  const served = new Set(results.flatMap((r) => (r.version ? [r.version] : [])));
  const { keep, drop } = splitVersions(versions, { exists: results.some((r) => r.name === name), served });
  const hashes: string[] = [];
  for (const v of keep) hashes.push(...(await manifestHashes(env, `${prefix}${v}.json`, budget)));
  await mark(env, gen, hashes, budget);
  for (const part of chunks(drop.map((v) => `${prefix}${v}.json`), 1000)) {
    budget.spend();
    await env.SITES_BUCKET!.delete(part);
  }
}

/** The mark phase, SITES_PER_LIST sites at a time; true when every site is marked. */
async function markPhase(env: Env, state: Extract<SweepState, { phase: "mark" }>, budget: Budget): Promise<boolean> {
  // A site costs a list, a query, a read per kept version and a few writes: stop while one more fits.
  while (budget.has(40)) {
    budget.spend();
    const page = await env.SITES_BUCKET!.list({ prefix: "manifests/", delimiter: "/", startAfter: state.after || undefined, limit: SITES_PER_LIST });
    for (const prefix of page.delimitedPrefixes) {
      await markSite(env, state.gen, prefix, budget);
      // Past every key under this prefix: versions and ".json" sort before "~".
      state.after = `${prefix}~`;
      if (!budget.has(40)) return false;
    }
    if (!page.truncated) return true;
  }
  return false;
}

/**
 * Sites published while the sweep runs may name an old file the marks missed: their current
 * manifests are marked before any blob goes. True once caught up to now.
 */
async function recheck(env: Env, state: Extract<SweepState, { phase: "sweep" }>, now: number, budget: Budget): Promise<boolean> {
  budget.spend();
  const { results } = await dbOf(env).prepare(`select "name", "updatedAt" from "site" where "kind" = 'static' and "updatedAt" >= ? order by "updatedAt" limit ?`).bind(state.checked, RECHECK_BATCH).all<{ name: string; updatedAt: number }>();
  for (const r of results) {
    if (!budget.has(4)) return false;
    budget.spend();
    const pointer = (await env.SITES_KV!.get(siteKey(r.name), { type: "json" })) as SitePointer | null;
    if (pointer?.kind === "static") await mark(env, state.gen, await manifestHashes(env, pointer.manifest, budget), budget);
    state.checked = r.updatedAt;
  }
  if (results.length < RECHECK_BATCH) {
    state.checked = now;
    return true;
  }
  return false;
}

/** The sweep phase, a page of blobs at a time; true when every blob is checked. */
async function sweepPhase(env: Env, state: Extract<SweepState, { phase: "sweep" }>, now: number, budget: Budget): Promise<boolean> {
  const cutoff = state.gen - BLOB_GRACE_MS;
  while (budget.has(5)) {
    if (!(await recheck(env, state, now, budget))) return false;
    budget.spend();
    const page = await env.SITES_BUCKET!.list({ prefix: "blobs/", startAfter: state.after || undefined, limit: 1000 });
    const old = page.objects.filter((o) => o.uploaded.getTime() < cutoff).map((o) => ({ key: o.key, uploaded: o.uploaded.getTime() }));
    const named = new Set<string>();
    for (const part of chunks(old.map((o) => o.key.slice("blobs/".length)), HASHES_PER_QUERY)) {
      budget.spend();
      const { results } = await dbOf(env).prepare(`select "hash" from "siteBlobMark" where "gen" = ? and "hash" in (select value from json_each(?))`).bind(state.gen, JSON.stringify(part)).all<{ hash: string }>();
      for (const r of results) named.add(r.hash);
    }
    const unused = unusedBlobs(old, named, cutoff);
    if (unused.length) {
      budget.spend();
      await env.SITES_BUCKET!.delete(unused);
      console.info(`[sites] deleted ${unused.length} unused files`);
    }
    const last = page.objects.at(-1);
    if (last) state.after = last.key;
    if (!page.truncated) return true;
  }
  return false;
}

/** Old generations' marks, a few thousand rows a query; true when none are left. */
async function prunePhase(env: Env, state: Extract<SweepState, { phase: "prune" }>, budget: Budget): Promise<boolean> {
  while (budget.has(1)) {
    budget.spend();
    const r = await dbOf(env).prepare(`delete from "siteBlobMark" where rowid in (select rowid from "siteBlobMark" where "gen" < ? limit 5000)`).bind(state.gen).run();
    if (!r.meta?.changes) return true;
  }
  return false;
}

async function sweepUnused(env: Env, now: number, budget: Budget) {
  const kv = env.SITES_KV!;
  let state = ((await kv.get(STATE_KEY, { type: "json" })) as SweepState | null) ?? { phase: "idle", last: 0 };
  budget.spend();
  // Saved after each phase step, so a run that dies keeps what it did.
  const save = (s: SweepState) => { budget.spend(); return kv.put(STATE_KEY, JSON.stringify(s)); };
  while (!budget.spent) {
    if (state.phase === "idle") {
      if (now - state.last < DAY) return;
      state = { phase: "mark", gen: now, after: "" };
    } else if (state.phase === "mark") {
      const done = await markPhase(env, state, budget);
      state = done ? { phase: "sweep", gen: state.gen, after: "", checked: state.gen } : state;
      if (!done) break;
    } else if (state.phase === "sweep") {
      const done = await sweepPhase(env, state, now, budget);
      state = done ? { phase: "prune", gen: state.gen } : state;
      if (!done) break;
    } else {
      const done = await prunePhase(env, state, budget);
      if (!done) break;
      state = { phase: "idle", last: state.gen };
      await save(state);
      return;
    }
  }
  await save(state);
}

/** One run of the cleanup (worker/index.ts `scheduled`). `calls`: its budget (smaller in tests, to run it in steps). */
export async function cleanUpSites(env: Env, now = Date.now(), calls = BUDGET): Promise<void> {
  if (!env.DB || !env.SITES_KV || !env.SITES_BUCKET) return;
  const budget = new Budget(calls);
  await expireInactive(env, now, budget);
  await sweepUnused(env, now, budget);
}
