// Vercel, through the official SDK (@vercel/sdk, its tree-shakable functions) over the
// no-CORS tunnel: the app's source goes up as a deployment and Vercel builds it (Next.js, or an
// Expo app's web export, `vercelBuild`). The project is created on the first deploy, then
// reused. Files go inline when small, else by SHA (uploadFile first).
import { VercelCore } from "@vercel/sdk/core.js";
import { deploymentsCreateDeployment } from "@vercel/sdk/funcs/deploymentsCreateDeployment.js";
import { deploymentsGetDeployment } from "@vercel/sdk/funcs/deploymentsGetDeployment.js";
import { deploymentsGetDeploymentEvents } from "@vercel/sdk/funcs/deploymentsGetDeploymentEvents.js";
import { deploymentsUploadFile } from "@vercel/sdk/funcs/deploymentsUploadFile.js";
import { aliasesAssignAlias } from "@vercel/sdk/funcs/aliasesAssignAlias.js";
import { projectsAddProjectDomain } from "@vercel/sdk/funcs/projectsAddProjectDomain.js";
import { projectsRequestPromote } from "@vercel/sdk/funcs/projectsRequestPromote.js";
import { projectsRequestRollback } from "@vercel/sdk/funcs/projectsRequestRollback.js";
import { domainsGetDomainConfig } from "@vercel/sdk/funcs/domainsGetDomainConfig.js";
import { projectsCreateProject } from "@vercel/sdk/funcs/projectsCreateProject.js";
import { projectsCreateProjectEnv } from "@vercel/sdk/funcs/projectsCreateProjectEnv.js";
import { projectsGetProject } from "@vercel/sdk/funcs/projectsGetProject.js";
import { teamsGetTeams } from "@vercel/sdk/funcs/teamsGetTeams.js";
import { userGetAuthUser } from "@vercel/sdk/funcs/userGetAuthUser.js";
import { HTTPClient } from "@vercel/sdk/lib/http.js";
import { ResponseValidationError } from "@vercel/sdk/models/responsevalidationerror.js";
import { VercelError } from "@vercel/sdk/models/vercelerror.js";
import type { Result } from "@vercel/sdk/types/fp.js";
import { base64, digest } from "./archive";
import { vercelEnvBodies } from "./envVars";
import { ApiError, errorText, hintFor, sleep } from "./http";
import { forHost } from "./source";
import type { Credentials } from "./store";
import type { DomainSetup } from "./targets";
import { DeployError, type DeployContext, type DeployOutcome, type DeployRecord, type SourceFile } from "./types";

export const VERCEL_TOKEN_URL = "https://vercel.com/account/settings/tokens";
const INLINE_MAX = 6 * 2 ** 20;

/**
 * How Vercel builds each kind it takes. Expo has no Vercel preset: its web export (Expo Router,
 * output "single") goes to dist/, and every path that isn't a file falls back to the app.
 */
function vercelBuild(kind: string) {
  if (kind === "expo") {
    const commands = { buildCommand: "npx expo export --platform web", outputDirectory: "dist" };
    return {
      create: commands,
      settings: { framework: null, ...commands },
      extra: [{ path: "vercel.json", text: JSON.stringify({ rewrites: [{ source: "/(.*)", destination: "/" }] }, null, 2) + "\n" }],
    };
  }
  return { create: { framework: "nextjs" as const }, settings: { framework: "nextjs" as const }, extra: [] };
}

const client = (net: typeof fetch, token: string) =>
  new VercelCore({ bearerToken: token, httpClient: new HTTPClient({ fetcher: (input, init) => net(input, init) }) });

/**
 * A call's value. The SDK checks every response against its schema; a field it doesn't know
 * yet is not a reason to fail a deploy, so a response that fails only that check is used as sent.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- the body may be the raw one that failed the SDK's schema, so callers read it loosely
async function value<T>(call: Promise<Result<T, Error>>, signal?: AbortSignal): Promise<any> {
  const r = await call;
  if (r.ok) return r.value;
  const e = r.error;
  if (e instanceof ResponseValidationError) return e.rawValue;
  if (signal?.aborted) throw new DeployError("Cancelled.");
  if (e instanceof VercelError) {
    let json: unknown = null;
    try { json = JSON.parse(e.body); } catch {}
    const invalidToken = (json as { error?: { invalidToken?: unknown } } | null)?.error?.invalidToken;
    throw new ApiError(e.statusCode, `api.vercel.com answered ${e.statusCode}: ${errorText(json, e.body)}`, hintFor(invalidToken ? 401 : e.statusCode));
  }
  throw new DeployError(`Couldn't reach api.vercel.com.`, e.message);
}

export type VercelScope = { id: string | null; name: string; kind: "personal" | "team" };

/** Checks the token and lists where it can deploy: the user's own scope and their teams. */
export async function vercelConnect(net: typeof fetch, token: string): Promise<{ user: string; scopes: VercelScope[] }> {
  const v = client(net, token);
  const { user } = await value(userGetAuthUser(v));
  const teams = await value(teamsGetTeams(v, { limit: 50 })).catch(() => ({ teams: [] }));
  const scopes: VercelScope[] = (teams.teams ?? []).map((t: { id: string; name?: string | null; slug: string }) => ({ id: t.id, name: t.name || t.slug, kind: "team" as const }));
  // Accounts made since Vercel's move to teams have no personal scope (defaultTeamId is set).
  if (!user.defaultTeamId) scopes.unshift({ id: null, name: user.username, kind: "personal" });
  else scopes.sort((a, b) => (a.id === user.defaultTeamId ? -1 : b.id === user.defaultTeamId ? 1 : 0));
  return { user: user.username, scopes };
}

export async function deployVercel(ctx: DeployContext, cred: Credentials["vercel"]): Promise<DeployOutcome> {
  const { signal, log } = ctx;
  const v = client(ctx.net, cred.token);
  const teamId = cred.teamId;
  const opts = { fetchOptions: { signal } };
  const build = vercelBuild(ctx.kind);
  // A production site deploys to production; the others make preview deployments under an alias.
  const production = (ctx.site?.env ?? "production") === "production";

  log(`Vercel project "${ctx.name}"${cred.teamName ? ` in ${cred.teamName}` : ""}${production ? "" : `, ${ctx.site!.env}`}`, "step");
  try {
    await value(projectsGetProject(v, { idOrName: ctx.name, teamId }, opts), signal);
    log("Using the existing project.");
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
    await value(projectsCreateProject(v, { teamId, requestBody: { name: ctx.name, ...build.create } }, opts), signal);
    log("Created the project.", "ok");
  }

  // The project's variables, encrypted on the Vercel project before the deployment is made:
  // its build reads them (NEXT_PUBLIC_* are inlined then) and so does the live app.
  for (const body of vercelEnvBodies(ctx.env, production)) {
    await value(projectsCreateProjectEnv(v, { idOrName: ctx.name, teamId, upsert: "true", requestBody: body }, opts), signal);
    log(`Set ${body.key} on the project.`);
  }

  const source = await ctx.guest.source(ctx);
  // The app's database (src/db/guestDb.ts): local PGlite here, the visitor's own Postgres live.
  if (source.some((f) => f.path === "lib/db.js") && !ctx.env.DATABASE_URL) log("The app has a database, but no database URL is set. Add one in Publish so the live site can store data.", "warn");
  const files = forHost(source, log, "", ctx.kind);
  for (const x of build.extra) if (!files.some((f) => f.path === x.path)) files.push({ path: x.path, bytes: new TextEncoder().encode(x.text) });
  const total = files.reduce((n, f) => n + f.bytes.length, 0);
  const refs = total <= INLINE_MAX ? inline(files) : await uploadBySha(ctx, v, teamId, files);

  log("Creating the deployment", "step");
  const dep = await value(deploymentsCreateDeployment(v, {
    teamId,
    skipAutoDetectionConfirmation: "1",
    requestBody: { name: ctx.name, project: ctx.name, ...(production ? { target: "production" as const } : {}), files: refs, projectSettings: build.settings, meta: { source: "noveo" } },
  }, opts), signal);
  return finish(ctx, v, teamId, dep, production);
}

/**
 * Build from GitHub: Vercel builds a commit already pushed to the site's branch (./github.ts),
 * through its GitHub app on that repository. The project's settings and variables are set as
 * for an upload first.
 */
export async function deployVercelGit(ctx: DeployContext, cred: Credentials["vercel"], git: { owner: string; repo: string; ref: string; sha: string }): Promise<DeployOutcome> {
  const v = client(ctx.net, cred.token);
  const teamId = cred.teamId;
  const opts = { fetchOptions: { signal: ctx.signal } };
  const build = vercelBuild(ctx.kind);
  const production = (ctx.site?.env ?? "production") === "production";
  try {
    await value(projectsGetProject(v, { idOrName: ctx.name, teamId }, opts), ctx.signal);
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
    await value(projectsCreateProject(v, { teamId, requestBody: { name: ctx.name, ...build.create } }, opts), ctx.signal);
    ctx.log("Created the project.", "ok");
  }
  for (const body of vercelEnvBodies(ctx.env, production)) await value(projectsCreateProjectEnv(v, { idOrName: ctx.name, teamId, upsert: "true", requestBody: body }, opts), ctx.signal);
  ctx.log(`Building ${git.owner}/${git.repo}@${git.sha.slice(0, 7)} on Vercel`, "step");
  const dep = await value(deploymentsCreateDeployment(v, {
    teamId,
    skipAutoDetectionConfirmation: "1",
    requestBody: {
      name: ctx.name, project: ctx.name, ...(production ? { target: "production" as const } : {}), projectSettings: build.settings, meta: { source: "noveo" },
      gitSource: { type: "github", org: git.owner, repo: git.repo, ref: git.ref, sha: git.sha },
    },
  }, opts), ctx.signal).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 400 || e.status === 404)) throw new DeployError(`Vercel can't build ${git.owner}/${git.repo}.`, "Install Vercel's GitHub app on that repository (vercel.com/new), then publish again.");
    throw e;
  });
  return finish(ctx, v, teamId, dep, production);
}

/** Follows a deployment's build log and state until it's ready, then its address. */
// oxlint-disable-next-line typescript/no-explicit-any -- a deployment as the SDK returns it, read loosely (see value())
async function finish(ctx: DeployContext, v: VercelCore, teamId: string | undefined, dep: any, production: boolean): Promise<DeployOutcome> {
  const { signal, log } = ctx;
  const opts = { fetchOptions: { signal } };
  log(`Deployment ${dep.id}: ${dep.inspectorUrl ?? `https://${dep.url}`}`);

  // Build progress: the deployment's state, and its build log (events) as it grows.
  let since = 0;
  const seen = new Set<string>();
  let state: string = dep.readyState ?? "QUEUED";
  log(`State: ${state.toLowerCase()}`);
  ctx.progress("Building on Vercel", null);
  for (let i = 0; ; i++) {
    await sleep(i < 5 ? 1500 : 2500, signal);
    const events = await value(deploymentsGetDeploymentEvents(v, { idOrUrl: dep.id, teamId, builds: 1, direction: "forward", limit: -1, ...(since ? { since } : {}) }, opts), signal).catch((e) => {
      if (signal.aborted) throw e;
      return [];
    });
    for (const e of Array.isArray(events) ? events : []) {
      const text: string = e.payload?.text ?? e.text ?? "";
      const key = `${e.created}:${e.payload?.serial ?? e.serial ?? ""}:${text}`;
      if (!text || seen.has(key)) continue;
      seen.add(key);
      since = Math.max(since, Number(e.created) || 0);
      for (const line of text.split("\n")) if (line.trim()) log(line, e.type === "stderr" ? "warn" : "build");
    }
    dep = await value(deploymentsGetDeployment(v, { idOrUrl: dep.id, teamId }, opts), signal);
    const now = dep.readyState ?? dep.status ?? state;
    if (now !== state) { state = now; log(`State: ${state.toLowerCase()}`, state === "READY" ? "ok" : "info"); }
    // A preview's own alias is ours to assign (hostOf); production waits for Vercel's.
    if (state === "READY" && (!production || dep.aliasAssigned || i > 60)) break;
    if (state === "ERROR" || state === "CANCELED") {
      throw new DeployError(`The Vercel build ${state === "ERROR" ? "failed" : "was cancelled"}${dep.errorMessage ? `: ${dep.errorMessage}` : "."}`, dep.inspectorUrl ? `Full log: ${dep.inspectorUrl}` : undefined);
    }
  }
  return { url: `https://${await hostOf(ctx, v, teamId, dep, production)}`, id: dep.id, dashboard: dep.inspectorUrl };
}

/** Production's shortest alias; for another environment, its own alias (name-preview.vercel.app), else the deployment's URL. */
// oxlint-disable-next-line typescript/no-explicit-any -- a deployment as the SDK returns it, read loosely (see value())
async function hostOf(ctx: DeployContext, v: VercelCore, teamId: string | undefined, dep: any, production: boolean): Promise<string> {
  if (production) return (dep.alias as string[] | undefined)?.slice().sort((a, b) => a.length - b.length)[0] ?? dep.url;
  const alias = envAlias(ctx);
  const opts = { fetchOptions: { signal: ctx.signal } };
  try {
    await value(aliasesAssignAlias(v, { id: dep.id, teamId, requestBody: { alias } }, opts), ctx.signal);
    ctx.log(`Alias: ${alias}`, "ok");
    return alias;
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    ctx.log(`Couldn't take ${alias} (${(e as Error).message}); the site answers at its deployment link.`, "warn");
    return dep.url;
  }
}

/** A non-production site's fixed address on Vercel: acme-preview.vercel.app. */
const envAlias = (ctx: DeployContext) => `${ctx.name}-${ctx.site?.env === "development" ? "dev" : ctx.site?.env ?? "preview"}.vercel.app`;

/**
 * Promote: another site's deployment (a preview of the same project) goes live here without a
 * build of the current files. Production takes it through Vercel's promote; when Vercel won't
 * promote a preview deployment as it is, it redeploys that same deployment's source to
 * production. Another environment points its alias at it.
 */
export async function promoteVercel(ctx: DeployContext, cred: Credentials["vercel"], from: DeployRecord): Promise<DeployOutcome> {
  if (!from.id) throw new DeployError("That deploy has no Vercel id to promote.");
  const v = client(ctx.net, cred.token);
  const teamId = cred.teamId;
  const opts = { fetchOptions: { signal: ctx.signal } };
  if ((ctx.site?.env ?? "production") !== "production") {
    const alias = envAlias(ctx);
    await value(aliasesAssignAlias(v, { id: from.id, teamId, requestBody: { alias } }, opts), ctx.signal);
    return { url: `https://${alias}`, id: from.id, dashboard: from.dashboard };
  }
  try {
    await value(projectsRequestPromote(v, { projectId: ctx.name, deploymentId: from.id, teamId }, opts), ctx.signal);
    ctx.log("Vercel is pointing production at it.", "ok");
    const dep = await value(deploymentsGetDeployment(v, { idOrUrl: from.id, teamId }, opts), ctx.signal);
    return { url: `https://${ctx.name}.vercel.app`, id: from.id, dashboard: dep.inspectorUrl ?? from.dashboard };
  } catch (e) {
    if (ctx.signal.aborted || !(e instanceof ApiError) || e.status >= 500) throw e;
    ctx.log(`Vercel didn't promote it as it is (${e.message}). Building the same source for production.`, "warn");
  }
  let dep = await value(deploymentsCreateDeployment(v, { teamId, forceNew: "1", requestBody: { name: ctx.name, project: ctx.name, deploymentId: from.id, target: "production", meta: { source: "noveo", promotedFrom: from.id } } }, opts), ctx.signal);
  ctx.progress("Building on Vercel", null);
  for (let i = 0; ; i++) {
    await sleep(i < 5 ? 1500 : 2500, ctx.signal);
    dep = await value(deploymentsGetDeployment(v, { idOrUrl: dep.id, teamId }, opts), ctx.signal);
    const state = dep.readyState ?? dep.status;
    if (state === "READY" && (dep.aliasAssigned || i > 60)) break;
    if (state === "ERROR" || state === "CANCELED") throw new DeployError(`The Vercel build ${state === "ERROR" ? "failed" : "was cancelled"}${dep.errorMessage ? `: ${dep.errorMessage}` : "."}`, dep.inspectorUrl ? `Full log: ${dep.inspectorUrl}` : undefined);
  }
  return { url: `https://${await hostOf(ctx, v, teamId, dep, true)}`, id: dep.id, dashboard: dep.inspectorUrl };
}

/** Roll back: production through Vercel's rollback, another environment by pointing its alias back. */
export async function rollbackVercel(ctx: DeployContext, cred: Credentials["vercel"], to: DeployRecord): Promise<DeployOutcome> {
  if (!to.id) throw new DeployError("That deploy has no Vercel id to roll back to.");
  const v = client(ctx.net, cred.token);
  const opts = { fetchOptions: { signal: ctx.signal } };
  if ((ctx.site?.env ?? "production") !== "production") {
    const alias = envAlias(ctx);
    await value(aliasesAssignAlias(v, { id: to.id, teamId: cred.teamId, requestBody: { alias } }, opts), ctx.signal);
    return { url: `https://${alias}`, id: to.id, dashboard: to.dashboard };
  }
  await value(projectsRequestRollback(v, { projectId: ctx.name, deploymentId: to.id, teamId: cred.teamId, description: "Rolled back from Noveo" }, opts), ctx.signal);
  ctx.log("Vercel is pointing production back at it.", "ok");
  return { url: to.url, id: to.id, dashboard: to.dashboard };
}

/** Adds a domain to the site's Vercel project and reads what DNS it still needs. */
export async function addVercelDomain(ctx: DeployContext, cred: Credentials["vercel"], domain: string): Promise<DomainSetup> {
  const v = client(ctx.net, cred.token);
  const opts = { fetchOptions: { signal: ctx.signal } };
  const production = (ctx.site?.env ?? "production") === "production";
  await value(projectsAddProjectDomain(v, { idOrName: ctx.name, teamId: cred.teamId, requestBody: { name: domain, ...(production ? {} : { gitBranch: null }) } }, opts), ctx.signal).catch((e: unknown) => {
    // Already on this project: carry on to its DNS.
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
  });
  const config = await value(domainsGetDomainConfig(v, { domain, projectIdOrName: ctx.name, teamId: cred.teamId }, opts), ctx.signal);
  const apex = domain.split(".").length <= 2;
  const cname = (config.recommendedCNAME as { value?: string; rank?: number }[] | undefined)?.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]?.value ?? "cname.vercel-dns.com";
  const ipv4 = (config.recommendedIPv4 as { value?: string[]; rank?: number }[] | undefined)?.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]?.value?.[0] ?? "76.76.21.21";
  const records = apex ? [{ type: "A", name: "@", value: ipv4 }] : [{ type: "CNAME", name: domain.split(".")[0]!, value: cname.replace(/\.$/, "") }];
  return { ok: config.misconfigured === false, records };
}

const TEXTUAL = /\.(m?[jt]sx?|cjs|json|css|html?|md|mdx|txt|svg|ya?ml|toml|xml|csv)$|^[^.]*$|(^|\/)\.[a-z]+$/i;
const utf8 = new TextDecoder("utf-8", { fatal: true });

function inline(files: SourceFile[]) {
  return files.map((f) => {
    if (TEXTUAL.test(f.path)) {
      try { return { file: f.path, data: utf8.decode(f.bytes) }; } catch {}
    }
    return { file: f.path, data: base64(f.bytes), encoding: "base64" as const };
  });
}

async function uploadBySha(ctx: DeployContext, v: VercelCore, teamId: string | undefined, files: SourceFile[]) {
  ctx.log(`Uploading ${files.length} files`, "step");
  const refs = [];
  for (const [i, f] of files.entries()) {
    ctx.progress("Uploading", i / files.length);
    const sha = await digest("SHA-1", f.bytes);
    await value(deploymentsUploadFile(v, { teamId, xVercelDigest: sha, contentLength: f.bytes.length, requestBody: f.bytes }, { signal: ctx.signal }), ctx.signal);
    refs.push({ file: f.path, sha, size: f.bytes.length });
  }
  ctx.progress("Uploading", 1);
  return refs;
}
