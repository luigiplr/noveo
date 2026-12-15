// Cloudflare Workers, through the official SDK (cloudflare) (kept, not offered: its API has no CORS), from
// build output made in the guest:
//   vinext   real Next.js on Workers: `vinext build` (Vite + @cloudflare/vite-plugin) gives a
//            Worker (dist/server, ES modules) and its assets (dist/client). Used when vinext
//            is installed in the app's node_modules.
//   static   otherwise `next build` with output: "export" gives out/, served as Workers static
//            assets by a two-line Worker. Server features (actions, dynamic handlers) can't work.
// Upload: the assets upload session (manifest of SHA-256 hashes, buckets of base64 files),
// then the script (metadata + modules) with the completion token, then the workers.dev route.
import Cloudflare, { APIError } from "cloudflare";
import { base64, digest } from "./archive";
import { buildEnv, cloudflareBindings } from "./envVars";
import { ApiError, errorText, hintFor, sleep } from "./http";
import { allPages } from "./pages";
import type { Credentials } from "./store";
import { DeployError, type BuildOutput, type DeployContext, type DeployOutcome, type SourceFile } from "./types";

const COMPAT_DATE = "2026-11-25";
const PERMISSIONS = [
  { key: "workers_scripts", type: "edit" },
  { key: "account_settings", type: "read" },
];
/** The dashboard's token form, pre-filled with the permissions a deploy needs. */
export const CLOUDFLARE_TOKEN_URL = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(JSON.stringify(PERMISSIONS))}&accountId=*&zoneId=all&name=${encodeURIComponent("Noveo deploy")}`;

const client = (net: typeof fetch, token: string) => new Cloudflare({ apiToken: token, fetch: net, maxRetries: 1 });

/** Cloudflare's codes for a token it refuses (as a 400 or 401). */
const BAD_TOKEN = [1000, 6003, 6111, 9106, 10000];

/** The SDK's errors as the deploy's own: the API's message and a hint. */
async function call<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (signal?.aborted) throw new DeployError("Cancelled.");
    if (e instanceof APIError && e.status) {
      const body = { errors: e.errors };
      const bad = e.errors?.some((x) => BAD_TOKEN.includes(x.code ?? 0));
      throw new ApiError(e.status, `api.cloudflare.com answered ${e.status}: ${errorText(body, e.message)}`, hintFor(bad ? 401 : e.status));
    }
    throw new DeployError(`Couldn't reach api.cloudflare.com.`, (e as Error).message);
  }
}

export type CfAccount = { id: string; name: string };

/** Checks the token; lists the accounts it can see (empty for a token without Account Settings read). */
export async function cloudflareConnect(net: typeof fetch, token: string, accountId?: string): Promise<CfAccount[]> {
  const cf = client(net, token);
  try {
    const v = await call(cf.user.tokens.verify());
    if (v.status !== "active") throw new DeployError(`The token is ${v.status ?? "not active"}.`);
  } catch (e) {
    // Account-owned tokens verify on the account's own endpoint.
    if (!(e instanceof ApiError) || !accountId) throw e;
    await call(cf.accounts.tokens.verify({ account_id: accountId }));
  }
  // No Account Settings read: the account id is pasted instead.
  return cloudflareAccounts(net, token).catch(() => []);
}

/** The accounts a token can see. A sign-in's token (./signIn.ts) has no token to verify, so it starts here. */
export async function cloudflareAccounts(net: typeof fetch, token: string): Promise<CfAccount[]> {
  const cf = client(net, token);
  const all = await allPages((page, per_page) => cf.accounts.list({ per_page, page }), (a) => a.id);
  return all.map((a) => ({ id: a.id, name: a.name }));
}

/** Who a sign-in is: the account's email (scope user:read), or undefined. */
export const cloudflareUser = (net: typeof fetch, token: string): Promise<string | undefined> =>
  client(net, token).user.get().then((u) => (u as { email?: string }).email, () => undefined);

export const ext = (p: string) => (p.match(/\.([^./]+)$/)?.[1] ?? "").toLowerCase();

/** Static assets up: returns the completion token the script upload attaches. */
async function uploadAssets(ctx: DeployContext, cf: Cloudflare, accountId: string, files: SourceFile[]): Promise<string> {
  const ignore = files.find((f) => f.path === ".assetsignore");
  const ignored = ignore ? new TextDecoder().decode(ignore.bytes).split("\n").map((l) => l.trim()).filter(Boolean) : [];
  const assets = files.filter((f) => f.path !== ".assetsignore" && !ignored.some((g) => f.path === g || f.path.startsWith(g.replace(/\*+$/, ""))));
  const byHash = new Map<string, SourceFile>();
  const manifest: Record<string, { hash: string; size: number }> = {};
  for (const f of assets) {
    // Cloudflare's direct upload: 32 hex of SHA-256 over the base64 content plus the extension.
    const hash = (await digest("SHA-256", base64(f.bytes) + ext(f.path))).slice(0, 32);
    manifest[`/${f.path}`] = { hash, size: f.bytes.length };
    byHash.set(hash, f);
  }
  ctx.log(`Assets: ${assets.length} files`, "step");
  const session = await call(cf.workers.scripts.assets.upload.create(ctx.name, { account_id: accountId, manifest }, { signal: ctx.signal }), ctx.signal);
  const buckets = session.buckets ?? [];
  let completion = session.jwt ?? "";
  const todo = buckets.reduce((n, b) => n + b.length, 0);
  if (!todo) ctx.log("Every asset is already on Cloudflare.");
  // Bucket uploads authenticate with the session's token, not the API token.
  const up = client(ctx.net, session.jwt ?? "");
  let done = 0;
  for (const bucket of buckets) {
    const body: Record<string, string> = {};
    for (const hash of bucket) {
      const f = byHash.get(hash);
      if (!f) throw new DeployError(`Cloudflare asked for an asset that isn't in the manifest (${hash}).`);
      body[hash] = base64(f.bytes);
    }
    const r = await call(up.workers.assets.upload.create({ account_id: accountId, base64: true, body }, { signal: ctx.signal }), ctx.signal);
    done += bucket.length;
    ctx.progress("Uploading assets", done / todo);
    if (r?.jwt) completion = r.jwt;
  }
  if (todo) ctx.log(`Uploaded ${todo} new asset${todo === 1 ? "" : "s"}.`, "ok");
  return completion;
}

/** The Worker's modules from a vinext build (dist/server), by @cloudflare/vite-plugin's rules. */
export function workerModules(out: BuildOutput, log: DeployContext["log"]): { main: string; parts: File[] } {
  const w = out.wrangler ?? {};
  const main: string = w.main ?? "index.js";
  const parts: File[] = [];
  const skipped: string[] = [];
  for (const f of out.server ?? []) {
    const e = ext(f.path);
    const type =
      e === "js" || e === "mjs" ? "application/javascript+module" :
      e === "cjs" ? "application/javascript" :
      e === "wasm" ? "application/wasm" :
      e === "txt" || e === "html" || e === "sql" ? "text/plain" :
      e === "bin" ? "application/octet-stream" : null;
    if (!type || f.path === "wrangler.json") { skipped.push(f.path); continue; }
    parts.push(new File([f.bytes as BlobPart], f.path, { type }));
  }
  if (!parts.some((p) => p.name === main)) throw new DeployError(`The build has no ${main} (its Worker entry).`);
  log(`Worker: ${parts.length} modules${skipped.length ? ` (not uploaded: ${skipped.slice(0, 6).join(", ")}${skipped.length > 6 ? "…" : ""})` : ""}`);
  const unsupported = ["kv_namespaces", "r2_buckets", "d1_databases", "durable_objects", "services", "queues"].filter((k) => {
    const v = w[k] as { bindings?: unknown } | undefined;
    return Array.isArray(v) ? v.length : Array.isArray(v?.bindings) ? v.bindings.length : false;
  });
  if (unsupported.length) log(`The build's wrangler config declares ${unsupported.join(", ")}; deploys from the tab bind only the assets.`, "warn");
  return { main, parts };
}

const STATIC_WORKER = `export default {
  fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
`;

export async function deployCloudflare(ctx: DeployContext, cred: Credentials["cloudflare"]): Promise<DeployOutcome> {
  const { net, signal, log } = ctx;
  const A = cred.accountId;
  if (!/^[0-9a-f]{32}$/i.test(A)) throw new DeployError("The Cloudflare account id is 32 hex characters.");
  const cf = client(net, cred.token);

  const vinext = await ctx.guest.hasVinext();
  log(vinext ? "vinext is installed: real Next.js on Workers (vinext build)." : "No vinext in node_modules: a static export (next build, output: \"export\").", "step");
  // The build runs here, in the guest: NEXT_PUBLIC_* must be in its environment to be inlined.
  const out = await ctx.guest.build(vinext ? "vinext" : "static", { name: ctx.name, ctx, env: buildEnv(ctx.env) });
  if (!out.assets.length && out.kind === "static") throw new DeployError("The static export produced no files.");
  log(`Build done: ${out.assets.length} asset files${out.server ? `, ${out.server.length} server files` : ""}.`, "ok");

  const jwt = await uploadAssets(ctx, cf, A, out.assets);

  log(`Uploading the Worker "${ctx.name}"`, "step");
  const w = out.wrangler ?? {};
  const { main, parts } = out.kind === "vinext" ? workerModules(out, log) : { main: "worker.js", parts: [new File([STATIC_WORKER], "worker.js", { type: "application/javascript+module" })] };
  const config = out.kind === "vinext"
    ? { html_handling: w.assets?.html_handling ?? "auto-trailing-slash", not_found_handling: w.assets?.not_found_handling ?? "none", ...(w.assets?.run_worker_first !== undefined ? { run_worker_first: w.assets.run_worker_first } : {}) }
    : { html_handling: "auto-trailing-slash" as const, not_found_handling: "404-page" as const };
  const script = await call(cf.workers.scripts.update(ctx.name, {
    account_id: A,
    metadata: {
      main_module: main,
      compatibility_date: w.compatibility_date ?? COMPAT_DATE,
      compatibility_flags: w.compatibility_flags ?? (out.kind === "vinext" ? ["nodejs_compat"] : []),
      // The project's variables as the Worker's own: vars for NEXT_PUBLIC_*, secrets for the rest.
      bindings: [{ type: "assets", name: w.assets?.binding ?? "ASSETS" }, ...cloudflareBindings(ctx.env)],
      assets: { jwt, config },
      observability: { enabled: true },
    },
    files: parts,
  }, { signal }), signal);
  log(`Worker uploaded${script.etag ? ` (${script.etag.slice(0, 12)})` : ""}.`, "ok");

  // workers.dev: the account's subdomain, and this Worker's route on it.
  const sub = await call(cf.workers.subdomains.get({ account_id: A }, { signal }), signal).catch((e) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
  if (!sub?.subdomain) {
    throw new DeployError("The Worker is up, but this account has no workers.dev subdomain yet.", `Pick one once at https://dash.cloudflare.com/${A}/workers-and-pages, then deploy again.`);
  }
  await call(cf.workers.scripts.subdomain.create(ctx.name, { account_id: A, enabled: true, previews_enabled: false }, { signal }), signal);
  const url = `https://${ctx.name}.${sub.subdomain}.workers.dev`;

  // A new workers.dev route can take a few seconds to answer.
  ctx.progress("Waiting for workers.dev", null);
  for (let i = 0; i < 10; i++) {
    const r = await net(url, { method: "GET", signal }).catch(() => null);
    if (r && r.status < 500 && r.status !== 404) { log(`${url} answers (${r.status}).`, "ok"); break; }
    await sleep(2000, signal);
    if (i === 9) log("workers.dev hasn't answered yet; it usually does within a minute.", "warn");
  }
  return { url, id: script.etag, dashboard: `https://dash.cloudflare.com/${A}/workers/services/view/${ctx.name}/production`, mode: out.kind };
}
