// Publishing from the tab: a site's deploy, Promote and Roll back, and the downloads. One runs
// at a time (it keeps going when the dialog closes; the guest builds one app at a time) and the
// rest wait their turn. No Noveo backend: every call goes from this page to the provider's API
// with the browser's own fetch (src/net.ts), with the user's own token from IndexedDB (./store).
// The run's state is in ./state; the sites in ./sites.ts.
import { netFetch } from "@/net";
import { fixtureGuest, fixtureNet, fixtureMode } from "./fixtures";
import { slug } from "./source";
import { deployRun, setRun as set, type RunState } from "./state";
import { loadDeployEnv } from "./env";
import { envNames, envSummary } from "./envVars";
import { credentials, deployKey, projectPrefs, type CredentialProvider, type Credentials } from "./store";
import { openProject, targetOf } from "./targets";
import { DeployError, type DeployContext, type DeployOutcome, type DeployRecord, type LogLevel, type ProviderId, type Site } from "./types";

export type { ProviderId } from "./types";
export { useDeployRun } from "./state";

let controller: AbortController | null = null;
export const cancelDeploy = () => controller?.abort();
export const resetDeploy = () => { if (deployRun().status !== "running") set({ status: "idle", lines: [], result: null, error: null, phase: "", fraction: null }); };

/** The network the deployers use: the browser's own fetch, or the fixture (?deploy-fixture). */
export const deployNet = (): typeof fetch => (fixtureMode() ? fixtureNet : netFetch);

/** Name rules per provider (each target's nameMax): Vercel ≤100, Worker names ≤63, Railway is free-form. */
export const nameFor = (provider: ProviderId, projectName: string) => slug(projectName, targetOf(provider).nameMax);

// --- the queue -------------------------------------------------------------------------------

type Job = { key: string; run: () => Promise<DeployOutcome | null>; done: (v: DeployOutcome | null) => void; promise: Promise<DeployOutcome | null> };
const waiting: Job[] = [];
let busy = false;

/** Runs `run` now, or after the runs ahead of it. The same site asked twice while waiting runs once. */
function enqueue(key: string, run: () => Promise<DeployOutcome | null>): Promise<DeployOutcome | null> {
  const same = waiting.find((j) => j.key === key);
  if (same) return same.promise;
  let done!: (v: DeployOutcome | null) => void;
  const promise = new Promise<DeployOutcome | null>((r) => { done = r; });
  waiting.push({ key, run, done, promise });
  set({ queue: waiting.map((j) => j.key).slice(busy ? 0 : 1) });
  void pump();
  return promise;
}

async function pump() {
  if (busy) return;
  const job = waiting.shift();
  if (!job) return;
  busy = true;
  set({ queue: waiting.map((j) => j.key) });
  try { job.done(await job.run()); } catch { job.done(null); } finally {
    busy = false;
    set({ queue: waiting.map((j) => j.key) });
    void pump();
  }
}

/** Sites waiting their turn, for the card ("Waits for acme-dev"). */
export const isQueued = (s: RunState, projectId: string, siteId: string) => s.queue.includes(`${projectId}:${siteId}`);

// --- one run ---------------------------------------------------------------------------------

type Run = { projectId: string; projectName: string; site: Site | null; provider: ProviderId; action: RunState["action"]; auto?: boolean; pick?: string[] };

/** The run's frame: its state, log and cancel signal, a context for the deployer, and how it ends. */
async function execute(r: Run, body: (ctx: DeployContext, cred: unknown) => Promise<DeployOutcome>): Promise<DeployOutcome | null> {
  controller = new AbortController();
  const signal = controller.signal;
  const t0 = Date.now();
  const target = targetOf(r.provider);
  set({ status: "running", provider: r.provider, projectId: r.projectId, siteId: r.site?.id ?? null, action: r.action, lines: [], phase: "Starting", fraction: null, startedAt: t0, result: null, error: null, auto: !!r.auto });
  const log = (text: string, level: LogLevel = "info") => set((s) => ({ lines: s.lines.length > 4000 ? [...s.lines.slice(-3000), { t: Date.now() - t0, level, text }] : [...s.lines, { t: Date.now() - t0, level, text }] }));
  const ctx: DeployContext = {
    // The guest side (reading the app, builds) loads with the first deploy.
    guest: fixtureMode() ? fixtureGuest : (await import("./guest")).linuxGuest,
    log,
    progress: (phase, fraction) => set({ phase, fraction }),
    signal,
    net: deployNet(),
    projectId: r.projectId,
    projectName: r.projectName,
    kind: openProject(r.projectId).kind,
    name: r.site?.name ?? nameFor(r.provider, r.projectName),
    site: r.site ?? undefined,
    pick: r.pick,
    env: {},
  };
  try {
    let cred: unknown;
    // Noveo hosting signs in with the Noveo account (./targets `account`); its API answers a missing sign-in.
    if (target.needsAccount && !target.account) {
      const p = r.provider as CredentialProvider;
      const saved = await credentials.get(p);
      if (!saved) throw new DeployError(`Connect your ${target.label} account first.`);
      // A sign-in's access token, renewed first when it is close to expiry (./signIn).
      cred = withAccount(p, await (await import("./signIn")).freshCredential(p, saved), r.site?.account);
    }
    const out = await body(ctx, cred);
    set({ status: "done", result: out, phase: "", fraction: null });
    if (target.host) log(`Live at ${out.url} (${Math.round((Date.now() - t0) / 1000)} s)`, "ok");
    return out;
  } catch (e) {
    const err = e as DeployError;
    const cancelled = signal.aborted;
    log(cancelled ? "Cancelled." : err.message, "error");
    if (err.hint && !cancelled) log(err.hint, "warn");
    set({ status: "error", error: { message: cancelled ? "Cancelled." : err.message, hint: cancelled ? undefined : err.hint, code: cancelled ? undefined : err.code }, phase: "", fraction: null });
    return null;
  } finally {
    controller = null;
  }
}

/** The team or account a site deploys to, over the credential's own choice. */
function withAccount(p: CredentialProvider, cred: Credentials[CredentialProvider], account: Site["account"]): unknown {
  if (!account) return cred;
  if (p === "vercel") return { ...cred, teamId: account.id ?? undefined, teamName: account.name };
  if (p === "cloudflare") return account.id ? { ...cred, accountId: account.id, accountName: account.name } : cred;
  return { ...cred, workspaceId: account.id ?? undefined, workspaceName: account.name };
}

/** The credential a site's host calls with outside a run (Project settings' domains): renewed, with the site's team or account. */
export async function credFor(site: Site): Promise<unknown> {
  const target = targetOf(site.provider);
  if (!target.needsAccount || target.account) return undefined;
  const p = site.provider as CredentialProvider;
  const saved = await credentials.get(p);
  if (!saved) throw new DeployError(`Connect your ${target.label} account first.`);
  return withAccount(p, await (await import("./signIn")).freshCredential(p, saved), site.account);
}

async function siteOf(projectId: string, siteId: string): Promise<Site> {
  const site = (await projectPrefs.sites(projectId)).find((s) => s.id === siteId);
  if (!site) throw new DeployError("That site isn't in this project any more.");
  return site;
}

/** The site's variables on the context, logged by name; a warning when it shares production's database. */
async function withEnv(ctx: DeployContext, site: Site) {
  const env = await loadDeployEnv(ctx.projectId, site);
  ctx.env = env.env;
  const summary = envSummary(envNames(env.env));
  if (summary) ctx.log(summary);
  if (env.fieldOverridden) ctx.log("DATABASE_URL comes from the project's secrets, not the database URL in Publish.", "warn");
  if (env.sharesProduction && site.env !== "production") ctx.log(`This ${site.env} site uses the production database. Give it its own in Project settings › Backend.`, "warn");
}

/** After a site goes live: the backend's sign-in addresses, and whether it answers. Neither fails the publish. */
async function afterLive(ctx: DeployContext, site: Site, url: string): Promise<DeployRecord["health"]> {
  const [{ checkLive }, { allowSignInUrl }] = await Promise.all([import("./check"), import("./data")]);
  if (!fixtureMode()) await allowSignInUrl(ctx, site, url).catch((e: Error) => ctx.log(`Couldn't add ${url} to the sign-in addresses: ${e.message}`, "warn"));
  return checkLive(ctx, url).catch(() => undefined);
}

/** `human`: a Turnstile token from Publish, for a new noveo.site name (./noveo.ts). */
export type PublishOpts = { projectName: string; auto?: boolean; hash?: string; pick?: string[]; allowDrops?: boolean; human?: string };

/**
 * Publishes the project's current files to one of its sites: the security check is the caller's
 * (Publish runs it first), then the site's variables, its database's migrations, the deploy,
 * and the record. `hash`: the deploy key Keep in sync already took; otherwise taken here.
 */
export function publishSite(projectId: string, siteId: string, opts: PublishOpts): Promise<DeployOutcome | null> {
  return enqueue(`${projectId}:${siteId}`, async () => {
    const site = await siteOf(projectId, siteId).catch(() => null);
    if (!site) return null;
    const target = targetOf(site.provider);
    const pick = opts.pick ?? (await projectPrefs.get(projectId)).picks?.[site.provider];
    if (opts.pick) await projectPrefs.patch(projectId, (p) => ({ ...p, picks: { ...p.picks, [site.provider]: opts.pick } }));
    return execute({ projectId, projectName: opts.projectName, site, provider: site.provider, action: "deploy", auto: opts.auto, pick }, async (ctx, cred) => {
      // A live site keeps its own settings, and a WordPress push has no variables or database.
      const hosting = target.host && !target.liveSite;
      ctx.human = opts.human;
      if (hosting) await withEnv(ctx, site);
      // Taken before the files are read: a change made during the deploy makes it stale.
      const hash = hosting ? opts.hash ?? (await deployKey(await ctx.guest.fingerprint?.().catch(() => undefined), ctx.env)) : undefined;
      if (hosting) {
        const data = await import("./data");
        await data.migrate(ctx, site, { refuseDrops: site.env === "production" && !opts.allowDrops });
        if (!fixtureMode()) await data.shipSupabase(ctx, site);
      }
      const out = site.github ? await (await import("./github")).deployFromGithub(ctx, cred, site) : await target.deploy(ctx, cred);
      if (target.host) {
        const health = hosting ? await afterLive(ctx, site, out.url) : undefined;
        await projectPrefs.record(projectId, site.id, { provider: site.provider, url: out.url, at: Date.now(), id: out.id, dashboard: out.dashboard, mode: out.mode, hash, ...(health ? { health } : {}) });
      }
      return out;
    });
  });
}

/** Whether a site's host can put another site's deploy live as it is (Vercel's promote, Noveo's pointer). */
export const canPromote = (provider: ProviderId) => !!targetOf(provider).promote;
/** Whether a deploy in a site's history can go live again (Vercel's rollback; a static Noveo version). */
export const canRollback = (provider: ProviderId, rec: DeployRecord) => !!targetOf(provider).rollback && (targetOf(provider).rollbackable?.(rec) ?? true);

/**
 * Puts `from` (another site's deploy on the same host) live on `siteId` without building again,
 * after the site's own database has the migrations it needs. A host that can't do that builds the
 * current files instead (publishSite).
 */
export function promoteSite(projectId: string, siteId: string, from: DeployRecord, opts: PublishOpts): Promise<DeployOutcome | null> {
  return enqueue(`${projectId}:${siteId}`, async () => {
    const site = await siteOf(projectId, siteId).catch(() => null);
    if (!site) return null;
    const target = targetOf(site.provider);
    if (!target.promote) return null;
    return execute({ projectId, projectName: opts.projectName, site, provider: site.provider, action: "promote" }, async (ctx, cred) => {
      await withEnv(ctx, site);
      await (await import("./data")).migrate(ctx, site, { refuseDrops: !opts.allowDrops });
      ctx.log(`Promoting ${from.url.replace(/^https:\/\//, "")} to ${site.name}`, "step");
      const out = await target.promote!(ctx, cred, from);
      const health = await afterLive(ctx, site, out.url);
      await projectPrefs.record(projectId, site.id, { provider: site.provider, url: out.url, at: Date.now(), id: out.id ?? from.id, dashboard: out.dashboard ?? from.dashboard, mode: out.mode ?? from.mode, hash: from.hash, via: "promote", ...(health ? { health } : {}) });
      return out;
    });
  });
}

/** Puts an earlier deploy of the site live again. Its database stays as it is. */
export function rollbackSite(projectId: string, siteId: string, to: DeployRecord, opts: PublishOpts): Promise<DeployOutcome | null> {
  return enqueue(`${projectId}:${siteId}`, async () => {
    const site = await siteOf(projectId, siteId).catch(() => null);
    if (!site) return null;
    const target = targetOf(site.provider);
    if (!target.rollback) return null;
    return execute({ projectId, projectName: opts.projectName, site, provider: site.provider, action: "rollback" }, async (ctx, cred) => {
      ctx.log(`Rolling ${site.name} back to the deploy of ${new Date(to.at).toLocaleString()}`, "step");
      const out = await target.rollback!(ctx, cred, to);
      await projectPrefs.record(projectId, site.id, { ...to, url: out.url, at: Date.now(), via: "rollback", health: undefined });
      return out;
    });
  });
}

/** A download (the source or wp-content as a .zip): no site, no record. */
export function runDownload(provider: ProviderId, opts: { projectId: string; projectName: string; pick?: string[] }): Promise<DeployOutcome | null> {
  return enqueue(`${opts.projectId}:download:${provider}`, () =>
    execute({ projectId: opts.projectId, projectName: opts.projectName, site: null, provider, action: "deploy", pick: opts.pick }, (ctx, cred) => targetOf(provider).deploy(ctx, cred)),
  );
}

export { targetOf } from "./targets";

/** ?deploy-fixture=all also offers the blocked targets, to check their flows. */
const showAll = () => { try { return new URLSearchParams(location.search).get("deploy-fixture") === "all"; } catch { return false; } };
/** Whether a target needs the extension or a Relay to deploy from here. */
export const needsBridge = (p: ProviderId) => !showAll() && !!targetOf(p).blocked;
