// /api/sites: publishing to name.noveo.site (free with a Noveo account, more with Pro: ./plan.ts).
// The tab builds the site in its own Linux and sends the output here; this Worker checks the
// account, stores the files and points the site's name at them. Two kinds:
//   static  files in R2 under their content hash (each one uploaded once, ever), and a manifest
//           per version; apps/sites/worker.ts serves them
//   worker  server code (a vinext build): its own Worker in our Workers for Platforms namespace,
//           with its assets (./platform.ts); apps/sites/worker.ts dispatches to it
import { sessionOf, type AccountsEnv } from "../auth";
import type { D1, SitesEnv } from "./bindings";
import { hasPro } from "../billing/entitlement";
import { planFor, type HostingPlan, type PlanEnv } from "./plan";
import { assetSession, deleteScript, putScript, uploadBucket, type ScriptModule } from "./platform";
import { blobKey, HEX64, manifestKey, nameProblem, scriptName, siteKey, type SitePointer, type StaticManifest } from "./registry";
import { humanProblem, turnstileOn, type TurnstileEnv } from "./turnstile";

type Env = AccountsEnv & SitesEnv & PlanEnv & TurnstileEnv & { PRO_LIVE?: string };

const MAX_FILE = 25 * 1024 * 1024;
const MAX_FILES = 20_000;
const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

class Fail extends Error {
  /** `code` "human": a new site needs the Turnstile check first (src/deploy/noveo.ts shows it again). */
  constructor(readonly status: number, message: string, readonly code?: "human") { super(message); }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const db = (env: Env) => env.DB as unknown as D1;
const version = () => `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function body<T>(request: Request): Promise<T> {
  try { return (await request.json()) as T; } catch { throw new Fail(400, "Send JSON."); }
}

type SiteRow = { name: string; userId: string; kind: string | null; version: string | null; projectName: string | null; updatedAt: number };

/**
 * The name for this account: claimed now if it's free, refused if someone else has it. A free
 * account claims a new one only with a Turnstile token in `x-turnstile-token` (./turnstile.ts).
 */
async function own(env: Env, userId: string, name: string, plan?: HostingPlan, request?: Request): Promise<SiteRow | null> {
  const problem = nameProblem(name);
  if (problem) throw new Fail(400, problem);
  const row = await db(env).prepare(`select * from "site" where "name" = ?`).bind(name).first<SiteRow>();
  if (row && row.userId !== userId) throw new Fail(409, "That name is taken. Pick another.");
  if (row || !plan) return row;
  const count = await db(env).prepare(`select count(*) as n from "site" where "userId" = ?`).bind(userId).first<{ n: number }>();
  if ((count?.n ?? 0) >= plan.sites) throw new Fail(403, plan.pro ? `You have ${plan.sites} sites already. Delete one first.` : `Free accounts can have ${plan.sites} sites. Delete one first${env.PRO_LIVE === "1" ? ", or get more with Pro" : ""}.`);
  const human = await humanProblem(env, { pro: plan.pro, token: request?.headers.get("x-turnstile-token") ?? null, ip: request?.headers.get("cf-connecting-ip") ?? null });
  if (human) throw new Fail(403, human, "human");
  const now = Date.now();
  await db(env).prepare(`insert into "site" ("name", "userId", "createdAt", "updatedAt") values (?, ?, ?, ?)`).bind(name, userId, now, now).run();
  return null;
}

async function point(env: Env, name: string, userId: string, to: SitePointer, projectName: string | undefined, previous: SiteRow | null) {
  await env.SITES_KV!.put(siteKey(name), JSON.stringify(to));
  // A publish starts its inactivity clock again (./sweep.ts), and clears an earlier warning.
  await db(env).prepare(`update "site" set "kind" = ?, "version" = ?, "projectName" = coalesce(?, "projectName"), "updatedAt" = ?, "warnedAt" = null where "name" = ? and "userId" = ?`)
    .bind(to.kind, to.version, projectName ?? null, Date.now(), name, userId).run();
  // A site that moved from server code to static files doesn't keep its old Worker.
  if (previous?.kind === "worker" && to.kind === "static") await deleteScript(env, scriptName(name));
}

const url = (env: Env, name: string) => `https://${name}.${env.SITES_DOMAIN ?? "noveo.site"}`;

const badge = (plan: HostingPlan) => (plan.badge ? { badge: true } : {});

/**
 * One publish (or one new file) against the plan's daily cap. A KV counter per account and UTC day: KV is eventually
 * consistent, so a burst can run a little past the cap, which is fine for a cap meant to slow abuse.
 */
async function spend(env: Env, userId: string, plan: HostingPlan, what: "publishes" | "uploads" = "publishes") {
  const cap = what === "publishes" ? plan.publishesPerDay : plan.uploadsPerDay;
  if (!Number.isFinite(cap)) return;
  const key = `${what}:${userId}:${new Date().toISOString().slice(0, 10)}`;
  const used = Number(await env.SITES_KV!.get(key, { type: "json" })) || 0;
  if (used >= cap) throw new Fail(429, what === "publishes" ? `Free accounts can publish ${cap} times a day. Try again tomorrow.` : `Free accounts can upload ${cap} new files a day. Try again tomorrow.`);
  await env.SITES_KV!.put(key, String(used + 1), { expirationTtl: 2 * 86_400 });
}

/** Every file the manifest names, already in R2 (heads, a few at a time). */
async function missingBlobs(env: Env, hashes: string[]) {
  const missing: string[] = [];
  for (let i = 0; i < hashes.length; i += 32) {
    const chunk = hashes.slice(i, i + 32);
    const heads = await Promise.all(chunk.map((h) => env.SITES_BUCKET!.head(blobKey(h))));
    heads.forEach((head, j) => { if (!head) missing.push(chunk[j]!); }); // heads[j] is chunk[j]'s
  }
  return missing;
}

/**
 * Which of the account's sites keeps version `v`'s manifest: `source` when it's there, else another
 * of its sites. A promote leaves the files under the site they were published to, while the record
 * a page keeps for Roll back names the site it went live on (src/deploy/noveo.ts pointNoveo).
 * Promotes only go between one account's own sites, so a version is always under one of them.
 */
async function versionOwner(env: Env, userId: string, source: string, v: string): Promise<string | null> {
  if (await env.SITES_BUCKET!.head(manifestKey(source, v))) return source;
  const { results } = await db(env).prepare(`select "name" from "site" where "userId" = ? and "name" != ?`).bind(userId, source).all<{ name: string }>();
  for (const { name } of results) if (await env.SITES_BUCKET!.head(manifestKey(name, v))) return name;
  return null;
}

type UploadSession = { userId: string; name: string; jwt: string; completion?: string };

async function route(request: Request, env: Env, url0: URL): Promise<Response> {
  if (!env.SITES_KV || !env.SITES_BUCKET || !env.DB) throw new Fail(503, "Hosting isn't set up here.");
  // Writes come from our own page (the browser sends Origin on them).
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin && new URL(origin).host !== url0.host) throw new Fail(403, "Wrong origin.");
  const session = await sessionOf(request, env);
  if (!session) throw new Fail(401, "Sign in to publish to Noveo.");
  const userId = session.user.id;
  const parts = url0.pathname.slice("/api/sites".length).split("/").filter(Boolean);

  if (request.method === "GET" && parts.length === 0) {
    const { results } = await db(env).prepare(`select "name", "kind", "projectName", "updatedAt" from "site" where "userId" = ? order by "updatedAt" desc`).bind(userId).all<SiteRow>();
    const plan = planFor(env, await hasPro(env, userId));
    // `turnstile`: the site key Publish shows the check with before a new site, or null when it isn't asked.
    return json(200, { sites: results.map((r) => ({ name: r.name, kind: r.kind, projectName: r.projectName, updatedAt: r.updatedAt, url: url(env, r.name) })), pro: !!plan?.pro, hosting: plan && { sites: plan.sites, siteBytes: plan.siteBytes }, turnstile: plan && turnstileOn(env, plan.pro) ? env.TURNSTILE_SITE_KEY : null });
  }

  // Deleting needs no plan: a site outlives the plan it was published under.
  if (request.method === "DELETE" && parts.length === 1 && parts[0]) {
    const name = parts[0];
    const row = await own(env, userId, name);
    await env.SITES_KV.delete(siteKey(name));
    if (row?.kind === "worker") await deleteScript(env, scriptName(name));
    await db(env).prepare(`delete from "site" where "name" = ? and "userId" = ?`).bind(name, userId).run();
    return json(200, { ok: true });
  }

  const plan = planFor(env, await hasPro(env, userId));
  if (!plan) throw new Fail(402, env.PRO_LIVE === "1" ? "Hosting on Noveo comes with Pro." : "Hosting on Noveo isn't open right now.");

  // Static files: which are new, and each new one's bytes (checked against its hash).
  if (parts[0] === "blobs") {
    if (request.method === "POST" && parts[1] === "missing") {
      const { hashes } = await body<{ hashes?: string[] }>(request);
      if (!Array.isArray(hashes) || hashes.length > 2000 || !hashes.every((h) => HEX64.test(h))) throw new Fail(400, "Send up to 2000 SHA-256 hashes.");
      return json(200, { missing: await missingBlobs(env, [...new Set(hashes)]) });
    }
    if (request.method === "PUT" && parts[1] && HEX64.test(parts[1])) {
      const size = Number(request.headers.get("content-length") ?? 0);
      if (size > MAX_FILE) throw new Fail(413, "Files can be 25 MB at most.");
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_FILE) throw new Fail(413, "Files can be 25 MB at most.");
      if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== parts[1]) throw new Fail(400, "The file doesn't match its hash.");
      await spend(env, userId, plan, "uploads");
      await env.SITES_BUCKET.put(blobKey(parts[1]), bytes);
      return json(200, { ok: true });
    }
    throw new Fail(404, "Not found.");
  }

  const name = parts[0];
  if (!name) throw new Fail(404, "Not found.");

  // POST /api/sites/:name/claim: the name, before the build, so a Turnstile token (good for five
  // minutes) is spent while it's fresh, not after a long build and upload.
  if (request.method === "POST" && parts[1] === "claim") {
    await own(env, userId, name, plan, request);
    return json(200, { ok: true });
  }

  // POST /api/sites/:name/static { manifest, projectName }: every file must be uploaded already.
  if (request.method === "POST" && parts[1] === "static") {
    const previous = await own(env, userId, name, plan, request);
    const { manifest, projectName } = await body<{ manifest?: StaticManifest; projectName?: string }>(request);
    const files = manifest?.files && typeof manifest.files === "object" ? Object.entries(manifest.files) : null;
    if (!files || !files.length || files.length > MAX_FILES) throw new Fail(400, "The site has no files, or too many.");
    let total = 0;
    for (const [path, f] of files) {
      if (!path.startsWith("/") || path.includes("..") || !HEX64.test(f?.hash ?? "") || !(f.size >= 0)) throw new Fail(400, `Bad file entry: ${path.slice(0, 80)}`);
      total += f.size;
    }
    if (total > plan.siteBytes) throw new Fail(413, plan.pro ? `A site can be ${mb(plan.siteBytes)} at most.` : `A free site can be ${mb(plan.siteBytes)} at most.`);
    const missing = await missingBlobs(env, [...new Set(files.map(([, f]) => f.hash))]);
    if (missing.length) return json(409, { error: "Some files aren't uploaded yet.", missing });
    await spend(env, userId, plan);
    const v = version();
    const clean: StaticManifest = { files: Object.fromEntries(files.map(([p, f]) => [p, { hash: f.hash, size: f.size, type: String(f.type || "application/octet-stream").slice(0, 100) }])) };
    await env.SITES_BUCKET.put(manifestKey(name, v), JSON.stringify(clean), { httpMetadata: { contentType: "application/json" } });
    await point(env, name, userId, { kind: "static", version: v, manifest: manifestKey(name, v), ...badge(plan) }, projectName?.slice(0, 120), previous);
    return json(200, { url: url(env, name), version: v });
  }

  // POST /api/sites/:name/point { from, version }: Promote and Roll back. The name serves a static
  // version that's already stored (its own earlier one, or one of another site of this account).
  if (request.method === "POST" && parts[1] === "point") {
    const previous = await own(env, userId, name, plan, request);
    const { from, version: v } = await body<{ from?: string; version?: string }>(request);
    const source = from || name;
    if (!v || !/^[0-9a-z]+-[0-9a-f]{8}$/.test(v) || nameProblem(source)) throw new Fail(400, "Send the site and version to point at.");
    if (source !== name) {
      const row = await db(env).prepare(`select "userId" from "site" where "name" = ?`).bind(source).first<{ userId: string }>();
      if (row?.userId !== userId) throw new Fail(404, "That site isn't yours.");
    }
    const owner = await versionOwner(env, userId, source, v);
    if (!owner) throw new Fail(404, "That version isn't kept any more.");
    await spend(env, userId, plan);
    await point(env, name, userId, { kind: "static", version: v, manifest: manifestKey(owner, v), ...badge(plan) }, undefined, previous);
    return json(200, { url: url(env, name), version: v });
  }

  // Server code: /api/sites/:name/worker/{session,bucket,script}.
  if (request.method === "POST" && parts[1] === "worker") {
    if (!env.SITES_NAMESPACE || !env.CF_ACCOUNT_ID || !env.SITES_API_TOKEN) throw new Fail(503, "Server sites aren't set up here yet. Static sites work.");
    const previous = await own(env, userId, name, plan, request);
    const step = parts[2];
    if (step === "session") {
      const { manifest } = await body<{ manifest?: Record<string, { hash: string; size: number }> }>(request);
      if (!manifest || typeof manifest !== "object") throw new Fail(400, "Send the assets' manifest.");
      const entries = Object.values(manifest);
      if (entries.length > MAX_FILES) throw new Fail(400, "Send the assets' manifest.");
      const total = entries.reduce((n, f) => n + (Number(f?.size) || 0), 0);
      if (total > plan.siteBytes) throw new Fail(413, plan.pro ? `A site can be ${mb(plan.siteBytes)} at most.` : `A free site can be ${mb(plan.siteBytes)} at most.`);
      await spend(env, userId, plan);
      const s = await assetSession(env, scriptName(name), manifest);
      const id = crypto.randomUUID();
      await env.SITES_KV.put(`upload:${id}`, JSON.stringify({ userId, name, jwt: s.jwt ?? "", completion: s.buckets?.length ? undefined : s.jwt } satisfies UploadSession), { expirationTtl: 3600 });
      return json(200, { session: id, buckets: s.buckets ?? [] });
    }
    const up = async (id: unknown) => {
      const s = typeof id === "string" ? ((await env.SITES_KV!.get(`upload:${id}`, { type: "json" })) as UploadSession | null) : null;
      if (!s || s.userId !== userId || s.name !== name) throw new Fail(400, "That upload expired. Publish again.");
      return { id: id as string, s };
    };
    if (step === "bucket") {
      const b = await body<{ session?: string; files?: Record<string, { base64: string; type: string }> }>(request);
      const { id, s } = await up(b.session);
      if (!b.files || !Object.keys(b.files).every((h) => /^[0-9a-f]{32}$/.test(h))) throw new Fail(400, "Bad bucket.");
      const done = await uploadBucket(env, s.jwt, b.files);
      if (done) await env.SITES_KV.put(`upload:${id}`, JSON.stringify({ ...s, completion: done }), { expirationTtl: 3600 });
      return json(200, { ok: true });
    }
    if (step === "script") {
      const b = await body<{ session?: string; main?: string; modules?: ScriptModule[]; compatibilityDate?: string; compatibilityFlags?: string[]; assetsConfig?: Record<string, unknown>; vars?: Record<string, string>; secrets?: Record<string, string>; projectName?: string }>(request);
      const { id, s } = await up(b.session);
      if (!s.completion) throw new Fail(400, "Some assets aren't uploaded yet.");
      if (!b.main || !Array.isArray(b.modules) || !b.modules.some((m) => m.name === b.main)) throw new Fail(400, "The Worker's entry module is missing.");
      const script = scriptName(name);
      const r = await putScript(env, script, {
        main: b.main,
        modules: b.modules,
        completionJwt: s.completion,
        compatibilityDate: /^\d{4}-\d{2}-\d{2}$/.test(b.compatibilityDate ?? "") ? b.compatibilityDate! : "2026-11-25",
        compatibilityFlags: (b.compatibilityFlags ?? ["nodejs_compat"]).filter((f) => /^[a-z0-9_]+$/.test(f)).slice(0, 20),
        assetsConfig: b.assetsConfig ?? {},
        vars: b.vars ?? {},
        secrets: b.secrets ?? {},
        tags: [`user:${userId}`, `site:${name}`],
      });
      await env.SITES_KV.delete(`upload:${id}`);
      const v = r.etag?.slice(0, 16) || version();
      await point(env, name, userId, { kind: "worker", version: v, script, ...badge(plan) }, b.projectName?.slice(0, 120), previous);
      return json(200, { url: url(env, name), version: v });
    }
  }
  throw new Fail(404, "Not found.");
}

export async function serveSites(request: Request, env: Env): Promise<Response | null> {
  const url0 = new URL(request.url);
  if (url0.pathname !== "/api/sites" && !url0.pathname.startsWith("/api/sites/")) return null;
  try {
    return await route(request, env, url0);
  } catch (e) {
    if (e instanceof Fail) return json(e.status, { error: e.message, ...(e.code ? { code: e.code } : {}) });
    console.error("[sites]", e);
    return json(502, { error: "Publishing failed. Try again." });
  }
}
