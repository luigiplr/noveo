// Noveo hosting (free, more with Pro): name.noveo.site, from the build this tab makes in its own Linux. Our
// Worker (worker/sites/api.ts) checks the account, stores the files and points the name at them.
//   static  `next build` with output: "export": each file goes up once, by its SHA-256, then a
//           manifest of paths
//   vinext  real Next.js with server code: its own Worker in our Workers for Platforms namespace,
//           assets first (Cloudflare's upload buckets), then the modules
import { withDefaults } from "@/headers";
import { PRO_LIVE } from "@/account/session";
import { base64, digest } from "./archive";
import { buildEnv, cloudflareBindings } from "./envVars";
import { DeployError, type DeployContext, type DeployOutcome, type SourceFile } from "./types";

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json", map: "application/json",
  txt: "text/plain; charset=utf-8", xml: "application/xml", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", woff: "font/woff",
  woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg",
  wav: "audio/wav", pdf: "application/pdf", wasm: "application/wasm", webmanifest: "application/manifest+json",
};
const extOf = (p: string) => (p.match(/\.([^./]+)$/)?.[1] ?? "").toLowerCase();
export const mimeOf = (p: string) => MIME[extOf(p)] ?? "application/octet-stream";

async function api<T>(ctx: DeployContext, path: string, init: RequestInit = {}): Promise<T> {
  // Our own origin: the page's fetch, with the session cookie.
  const r = await fetch(path, { ...init, credentials: "same-origin", signal: ctx.signal, headers: withDefaults({ "content-type": "application/json" }, init.headers) }).catch((e) => {
    if (ctx.signal.aborted) throw new DeployError("Cancelled.");
    throw new DeployError("Couldn't reach Noveo.", (e as Error).message);
  });
  const body = (await r.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  // A new site on a free account needs the Turnstile check, and this run had no token that passed: Publish asks again.
  if (body?.code === "human") throw new DeployError(body.error ?? "Confirm you're a person first.", undefined, "human");
  if (!r.ok) {
    const hint = r.status === 401 ? "Sign in to your Noveo account in Publish." : r.status === 402 && PRO_LIVE ? "Pro includes hosting on noveo.site." : undefined;
    throw new DeployError(body?.error ?? `Noveo answered ${r.status}.`, hint);
  }
  return body as T;
}

/**
 * The Turnstile token from Publish, on the calls that may claim a new name (worker/sites/api.ts
 * `own`). The server reads it only for a new site of a free account; each token passes once.
 */
const human = (ctx: DeployContext): Record<string, string> => (ctx.human ? { "x-turnstile-token": ctx.human } : {});

/** A few at a time, in order of the list; stops at the first failure. */
async function pool<T>(items: T[], size: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; await fn(items[i]!, i); }
  }));
}

async function deployStatic(ctx: DeployContext, files: SourceFile[]): Promise<DeployOutcome> {
  const manifest: Record<string, { hash: string; size: number; type: string }> = {};
  const byHash = new Map<string, SourceFile>();
  for (const f of files) {
    if (f.bytes.length > 25 * 1024 * 1024) throw new DeployError(`${f.path} is over 25 MB.`, "Noveo sites take files up to 25 MB.");
    const hash = await digest("SHA-256", f.bytes);
    manifest[`/${f.path}`] = { hash, size: f.bytes.length, type: mimeOf(f.path) };
    byHash.set(hash, f);
  }
  const hashes = [...byHash.keys()];
  const missing: string[] = [];
  for (let i = 0; i < hashes.length; i += 2000) missing.push(...(await api<{ missing: string[] }>(ctx, "/api/sites/blobs/missing", { method: "POST", body: JSON.stringify({ hashes: hashes.slice(i, i + 2000) }) })).missing);
  ctx.log(missing.length ? `Uploading ${missing.length} new file${missing.length === 1 ? "" : "s"} of ${files.length}` : "Every file is on Noveo already.", "step");
  let done = 0;
  await pool(missing, 6, async (hash) => {
    const f = byHash.get(hash)!;
    await api(ctx, `/api/sites/blobs/${hash}`, { method: "PUT", body: f.bytes as BodyInit, headers: { "content-type": "application/octet-stream" } });
    ctx.progress("Uploading files", ++done / missing.length);
  });
  const r = await api<{ url: string; version: string }>(ctx, `/api/sites/${ctx.name}/static`, { method: "POST", body: JSON.stringify({ manifest: { files: manifest }, projectName: ctx.projectName }) });
  return { url: r.url, id: r.version, mode: "static" };
}

async function deployWorker(ctx: DeployContext, out: Awaited<ReturnType<DeployContext["guest"]["build"]>>): Promise<DeployOutcome> {
  const { workerModules } = await import("./cloudflare");
  // Assets: Cloudflare's direct-upload hashes (32 hex of SHA-256 over base64 plus the extension).
  const ignore = out.assets.find((f) => f.path === ".assetsignore");
  const ignored = ignore ? new TextDecoder().decode(ignore.bytes).split("\n").map((l) => l.trim()).filter(Boolean) : [];
  const assets = out.assets.filter((f) => f.path !== ".assetsignore" && !ignored.some((g) => f.path === g || f.path.startsWith(g.replace(/\*+$/, ""))));
  const manifest: Record<string, { hash: string; size: number }> = {};
  const byHash = new Map<string, SourceFile>();
  for (const f of assets) {
    const hash = (await digest("SHA-256", base64(f.bytes) + extOf(f.path))).slice(0, 32);
    manifest[`/${f.path}`] = { hash, size: f.bytes.length };
    byHash.set(hash, f);
  }
  ctx.log(`Assets: ${assets.length} files`, "step");
  const { session, buckets } = await api<{ session: string; buckets: string[][] }>(ctx, `/api/sites/${ctx.name}/worker/session`, { method: "POST", body: JSON.stringify({ manifest }) });
  const todo = buckets.reduce((n, b) => n + b.length, 0);
  let done = 0;
  for (const bucket of buckets) {
    const files: Record<string, { base64: string; type: string }> = {};
    for (const hash of bucket) {
      const f = byHash.get(hash);
      if (!f) throw new DeployError(`Cloudflare asked for an asset that isn't in the build (${hash}).`);
      files[hash] = { base64: base64(f.bytes), type: mimeOf(f.path) };
    }
    await api(ctx, `/api/sites/${ctx.name}/worker/bucket`, { method: "POST", body: JSON.stringify({ session, files }) });
    done += bucket.length;
    ctx.progress("Uploading assets", done / todo);
  }
  if (todo) ctx.log(`Uploaded ${todo} new asset${todo === 1 ? "" : "s"}.`, "ok");

  const { main, parts } = workerModules(out, ctx.log);
  const modules = await Promise.all(parts.map(async (p) => ({ name: p.name, type: p.type, base64: base64(new Uint8Array(await p.arrayBuffer())) })));
  const vars: Record<string, string> = {}, secrets: Record<string, string> = {};
  for (const b of cloudflareBindings(ctx.env)) (b.type === "plain_text" ? vars : secrets)[b.name] = b.text;
  const w = out.wrangler ?? {};
  ctx.log("Uploading the server", "step");
  const r = await api<{ url: string; version: string }>(ctx, `/api/sites/${ctx.name}/worker/script`, {
    method: "POST",
    body: JSON.stringify({
      session,
      main,
      modules,
      compatibilityDate: w.compatibility_date,
      compatibilityFlags: w.compatibility_flags ?? ["nodejs_compat"],
      assetsConfig: { html_handling: w.assets?.html_handling ?? "auto-trailing-slash", not_found_handling: w.assets?.not_found_handling ?? "none", ...(w.assets?.run_worker_first !== undefined ? { run_worker_first: w.assets.run_worker_first } : {}) },
      vars,
      secrets,
      projectName: ctx.projectName,
    }),
  });
  return { url: r.url, id: r.version, mode: "vinext" };
}

export async function deployNoveo(ctx: DeployContext): Promise<DeployOutcome> {
  // The name first, before anything is built or uploaded: a name someone else has, a full plan or a
  // missing Turnstile check stops here, and a new site's token is spent while it's fresh.
  await api(ctx, `/api/sites/${ctx.name}/claim`, { method: "POST", body: "{}", headers: human(ctx) });
  const vinext = await ctx.guest.hasVinext();
  ctx.log(vinext ? "vinext is installed: real Next.js with its server (vinext build)." : "A static export (next build, output: \"export\").", "step");
  const out = await ctx.guest.build(vinext ? "vinext" : "static", { name: ctx.name, ctx, env: buildEnv(ctx.env) });
  if (!out.assets.length && out.kind === "static") throw new DeployError("The static export produced no files.");
  ctx.log(`Build done: ${out.assets.length} files${out.server ? `, ${out.server.length} server files` : ""}.`, "ok");
  const result = out.kind === "vinext" ? await deployWorker(ctx, out) : await deployStatic(ctx, out.assets);
  // Every edge picks up a change within about 30 s (KV's read cache in apps/sites/worker.ts).
  ctx.log("Live now; other regions follow within half a minute.");
  return result;
}

/**
 * Promote and Roll back on noveo.site: the site's name points at a static version that's already
 * there (its own earlier one, or another site's of this account). Nothing is uploaded or built.
 * Versions with server code aren't kept, so those can't go back (./targets rollbackable).
 */
export async function pointNoveo(ctx: DeployContext, to: { url: string; id?: string; mode?: string }): Promise<DeployOutcome> {
  if (to.mode !== "static" || !to.id) throw new DeployError("Only static versions can go live again.", "Publish the current files instead.");
  const from = new URL(to.url).hostname.split(".")[0]!;
  const r = await api<{ url: string; version: string }>(ctx, `/api/sites/${ctx.name}/point`, { method: "POST", body: JSON.stringify({ from, version: to.id }) });
  ctx.log("Live now; other regions follow within half a minute.");
  return { url: r.url, id: r.version, mode: "static" };
}
