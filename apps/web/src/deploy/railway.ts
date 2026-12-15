// Railway: the same upload `railway up` makes. The app's source as a gzipped tarball,
// POSTed to backboard's /project/:id/environment/:id/up?serviceId=..., then Railway builds
// it (Railpack: pnpm install, `next build`, `next start` on $PORT). The project, its
// environment and service are created by the public GraphQL API on the first deploy and
// reused after; the service gets a *.up.railway.app domain once.
import { ClientError, GraphQLClient } from "graphql-request";
import { tarGzip } from "./archive";
import { railwayVariables } from "./envVars";
import { ApiError, api, sleep } from "./http";
import { fmtBytes, forHost } from "./source";
import { projectPrefs, type Credentials } from "./store";
import { DeployError, type DeployContext, type DeployOutcome } from "./types";

const BACKBOARD = "https://backboard.railway.com";
const GQL = `${BACKBOARD}/graphql/v2`;
export const RAILWAY_TOKEN_URL = "https://railway.com/account/tokens";

/** Railway's public GraphQL API through graphql-request, over the given fetch. */
async function gql<T>(net: typeof fetch, token: string, query: string, variables: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  const client = new GraphQLClient(GQL, { fetch: net, headers: { authorization: `Bearer ${token}` } });
  try {
    return await client.request<T>({ document: query, variables, signal: signal });
  } catch (e) {
    if (signal?.aborted) throw new DeployError("Cancelled.");
    if (e instanceof ClientError) {
      const msg = e.response.errors?.map((x) => x.message).join("; ") || `answered ${e.response.status}`;
      throw new DeployError(`Railway: ${msg}`, /not authorized|unauthorized/i.test(msg) ? "Use an account or workspace token, not a project token." : undefined);
    }
    throw new DeployError(`Couldn't reach Railway.`, (e as Error).message);
  }
}

export type RailwayWorkspace = { id: string; name: string };

export async function railwayConnect(net: typeof fetch, token: string): Promise<{ user: string; workspaces: RailwayWorkspace[] }> {
  const d = await gql<{ me: { name?: string; email: string; workspaces: RailwayWorkspace[] } }>(net, token, `query { me { name email workspaces { id name } } }`);
  return { user: d.me.name || d.me.email, workspaces: d.me.workspaces ?? [] };
}

type Ids = { projectId: string; environmentId: string; serviceId: string; domain?: string };

/** The Railway ids, on the site being deployed. */
const saveIds = (ctx: DeployContext, railway: Ids) =>
  ctx.site ? projectPrefs.patchSite(ctx.projectId, ctx.site.id, (s) => ({ ...s, ids: { ...s.ids, railway } })) : projectPrefs.patch(ctx.projectId, (x) => ({ ...x, ids: { ...x.ids, railway } }));

async function ensureProject(ctx: DeployContext, cred: Credentials["railway"]): Promise<Ids> {
  const { net, signal, log } = ctx;
  // Each site keeps its own Railway project (sites read from old prefs carry theirs over).
  const saved = ctx.site ? (await projectPrefs.sites(ctx.projectId)).find((s) => s.id === ctx.site!.id)?.ids?.railway : (await projectPrefs.get(ctx.projectId)).ids.railway;
  if (saved) {
    const ok = await gql<{ project: { id: string; services: { edges: { node: { id: string } }[] } } | null }>(
      net, cred.token, `query($id: String!) { project(id: $id) { id services { edges { node { id } } } } }`, { id: saved.projectId }, signal,
    ).catch(() => null);
    if (ok?.project?.services.edges.some((e) => e.node.id === saved.serviceId)) {
      log("Using the Railway project from the last deploy.");
      return saved;
    }
    log("The last deploy's Railway project is gone; creating a new one.", "warn");
  }
  const p = await gql<{ projectCreate: { id: string; environments: { edges: { node: { id: string; name: string } }[] } } }>(
    net, cred.token,
    `mutation($input: ProjectCreateInput!) { projectCreate(input: $input) { id environments { edges { node { id name } } } } }`,
    { input: { name: ctx.name, description: `Deployed from Noveo (${ctx.projectName})`, ...(cred.workspaceId ? { workspaceId: cred.workspaceId } : {}) } },
    signal,
  );
  const envs = p.projectCreate.environments.edges.map((e) => e.node);
  const env = envs.find((e) => e.name === "production") ?? envs[0];
  if (!env) throw new DeployError("Railway made the project without an environment.");
  const s = await gql<{ serviceCreate: { id: string } }>(
    net, cred.token, `mutation($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }`, { input: { projectId: p.projectCreate.id, name: "web" } }, signal,
  );
  const ids = { projectId: p.projectCreate.id, environmentId: env.id, serviceId: s.serviceCreate.id };
  await saveIds(ctx, ids);
  log(`Created Railway project "${ctx.name}" with a service "web".`, "ok");
  return ids;
}

export async function deployRailway(ctx: DeployContext, cred: Credentials["railway"]): Promise<DeployOutcome> {
  const { net, signal, log } = ctx;
  log(`Railway project "${ctx.name}"${cred.workspaceName ? ` in ${cred.workspaceName}` : ""}`, "step");
  // Railway answers a request with a bad token as an anonymous one (projectCreate then makes a
  // temporary project nobody owns), so check who the token is before creating anything.
  await railwayConnect(net, cred.token).catch((e) => {
    throw new DeployError(`Railway didn't accept the saved token: ${(e as Error).message.replace(/^Railway: /, "")}`, "Forget it and connect a new one.");
  });
  const ids = await ensureProject(ctx, cred);

  // The project's variables on the service, before the upload: Railway's build reads them
  // (NEXT_PUBLIC_* are inlined then) and so does the app. Merged with what is there already;
  // skipDeploys, so the change doesn't redeploy the old build while this one goes up.
  const variables = railwayVariables(ctx.env);
  if (Object.keys(variables).length) {
    await gql<{ variableCollectionUpsert: boolean }>(
      net, cred.token, `mutation($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }`,
      { input: { projectId: ids.projectId, environmentId: ids.environmentId, serviceId: ids.serviceId, variables, skipDeploys: true } }, signal,
    );
    log(`Set ${Object.keys(variables).join(", ")} on the service.`);
  }

  const files = forHost(await ctx.guest.source(ctx), log);
  ctx.progress("Packing", null);
  const body = await tarGzip(files);
  log(`Uploading the source (${fmtBytes(body.length)} gzipped tarball)`, "step");
  ctx.progress("Uploading", null);
  let up: { deploymentId: string; url?: string; logsUrl?: string; deploymentDomain?: string };
  try {
    up = await api(net, `${BACKBOARD}/project/${ids.projectId}/environment/${ids.environmentId}/up?serviceId=${ids.serviceId}`, cred.token, {
      method: "POST",
      headers: { "content-type": "application/gzip" },
      raw: body as BodyInit,
      signal,
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 413) throw new DeployError(`Railway refused the upload as too large (${fmtBytes(body.length)}).`);
    throw e;
  }
  const logsUrl = up.logsUrl?.replace(/&+$/, "");
  log(`Deployment ${up.deploymentId}${logsUrl ? `: ${logsUrl}` : ""}`);

  // A public domain, made once per service.
  let domain = ids.domain ?? (up.deploymentDomain || undefined);
  if (!domain) {
    domain = await gql<{ serviceDomainCreate: { domain: string } }>(
      net, cred.token, `mutation($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { domain } }`, { input: { environmentId: ids.environmentId, serviceId: ids.serviceId } }, signal,
    ).then((d) => d.serviceDomainCreate.domain, (e) => { log(`Couldn't add a public domain: ${(e as Error).message}`, "warn"); return undefined; });
  }
  if (domain) await saveIds(ctx, { ...ids, domain });

  ctx.progress("Building on Railway", null);
  const seen = new Set<string>();
  let state = "";
  for (let i = 0; ; i++) {
    await sleep(i < 4 ? 2000 : 3000, signal);
    const d = await gql<{ deployment: { status: string; staticUrl?: string | null }; buildLogs: { message: string; timestamp: string; severity?: string }[] }>(
      net, cred.token,
      `query($id: String!) { deployment(id: $id) { status staticUrl } buildLogs(deploymentId: $id, limit: 500) { message timestamp severity } }`,
      { id: up.deploymentId }, signal,
    ).catch((e) => { if (signal.aborted) throw e; return null; });
    if (!d) continue;
    for (const l of d.buildLogs ?? []) {
      const key = `${l.timestamp}|${l.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      log(l.message, l.severity === "error" ? "warn" : "build");
    }
    if (d.deployment.status !== state) {
      state = d.deployment.status;
      log(`State: ${state.toLowerCase()}`, state === "SUCCESS" ? "ok" : "info");
    }
    if (state === "SUCCESS") {
      const host = domain ?? d.deployment.staticUrl ?? undefined;
      if (!host) throw new DeployError("Railway deployed the app, but it has no public domain.", "Add one in the service's Settings → Networking.");
      return { url: host.startsWith("http") ? host : `https://${host}`, id: up.deploymentId, dashboard: logsUrl ?? `https://railway.com/project/${ids.projectId}` };
    }
    if (["FAILED", "CRASHED", "REMOVED", "SKIPPED"].includes(state)) {
      throw new DeployError(`The Railway deployment ${state.toLowerCase()}.`, logsUrl ? `Full log: ${logsUrl}` : undefined);
    }
  }
}
