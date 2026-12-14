// One-click deploy from the tab: the targets, the run (one at a time, it keeps going when
// the dialog closes) and a small store the dialog reads. No Noveo backend: every call goes
// from this page to the provider's API with the browser's own fetch (src/net.ts), with the
// user's own token from IndexedDB (./store). The run's state is in ./state.
import { netFetch } from "@/net";
import { fixtureGuest, fixtureNet, fixtureMode } from "./fixtures";
import { forHost, slug } from "./source";
import { deployRun, setRun as set } from "./state";
import { loadDeployEnv } from "./env";
import { envNames, envSummary } from "./envVars";
import { credentials, deployKey, projectPrefs } from "./store";
import { DeployError, type DeployContext, type DeployOutcome, type DeployRecord, type LogLevel, type ProviderId } from "./types";

export type { ProviderId } from "./types";
export { deployRun, useDeployRun, type RunState } from "./state";

let controller: AbortController | null = null;
export const cancelDeploy = () => controller?.abort();
export const resetDeploy = () => { if (deployRun().status !== "running") set({ status: "idle", lines: [], result: null, error: null, phase: "", fraction: null }); };

/** The network the deployers use: the browser's own fetch, or the fixture (?deploy-fixture). */
export const deployNet = (): typeof fetch => (fixtureMode() ? fixtureNet : netFetch);

/** Name rules per provider: Vercel ≤100, Worker names ≤63, Railway is free-form. */
export const nameFor = (provider: ProviderId, projectName: string) => slug(projectName, provider === "cloudflare" ? 54 : provider === "noveo" ? 40 : 58);

/** `hash`: the deployKey Keep in sync already took (./sync); otherwise it is taken here. */
export async function runDeploy(provider: ProviderId, opts: { projectId: string; projectName: string; name: string; auto?: boolean; hash?: string }): Promise<DeployOutcome | null> {
  if (deployRun().status === "running") return null;
  controller = new AbortController();
  const signal = controller.signal;
  const t0 = Date.now();
  set({ status: "running", provider, projectId: opts.projectId, lines: [], phase: "Starting", fraction: null, startedAt: t0, result: null, error: null, auto: !!opts.auto });
  const log = (text: string, level: LogLevel = "info") => set((s) => ({ lines: s.lines.length > 4000 ? [...s.lines.slice(-3000), { t: Date.now() - t0, level, text }] : [...s.lines, { t: Date.now() - t0, level, text }] }));
  const ctx: DeployContext = {
    // The guest side (reading the app, builds) loads with the first deploy.
    guest: fixtureMode() ? fixtureGuest : (await import("./guest")).linuxGuest,
    log,
    progress: (phase, fraction) => set({ phase, fraction }),
    signal,
    net: deployNet(),
    projectId: opts.projectId,
    projectName: opts.projectName,
    name: opts.name,
    env: {},
  };
  try {
    await projectPrefs.patch(opts.projectId, (p) => ({ ...p, target: provider, names: { ...p.names, [provider]: opts.name } }));
    // The project's secrets and Deploy's database URL, as the host's variables (./envVars).
    // A download ships none: the .zip is the source, and its owner sets their own .env.
    if (provider !== "zip") {
      const { env, fieldOverridden } = await loadDeployEnv(opts.projectId);
      ctx.env = env;
      const summary = envSummary(envNames(env));
      if (summary) log(summary);
      if (fieldOverridden) log("DATABASE_URL comes from the project's secrets, not the database URL in Publish.", "warn");
    }
    // Taken before the files are read: a change made during the deploy makes it stale.
    const hash = provider === "zip" ? undefined : opts.hash ?? (await deployKey(await ctx.guest.fingerprint?.().catch(() => undefined), ctx.env));
    let out: DeployOutcome;
    if (provider === "zip") {
      out = await exportZip(ctx);
    } else if (provider === "noveo") {
      out = await (await import("./noveo")).deployNoveo(ctx);
    } else {
      const saved = await credentials.get(provider);
      if (!saved) throw new DeployError(`Connect your ${PROVIDERS[provider].label} account first.`);
      // A sign-in's access token, renewed first when it is close to expiry (./signIn).
      const cred = await (await import("./signIn")).freshCredential(provider, saved);
      // Each provider's SDK loads only when it deploys.
      out =
        provider === "vercel" ? await (await import("./vercel")).deployVercel(ctx, await (await import("./vercelSignIn")).freshVercelCredential(cred as any)) :
        provider === "cloudflare" ? await (await import("./cloudflare")).deployCloudflare(ctx, cred as any) :
        await (await import("./railway")).deployRailway(ctx, cred as any);
    }
    if (provider !== "zip") {
      const rec: DeployRecord = { provider, url: out.url, at: Date.now(), id: out.id, dashboard: out.dashboard, mode: out.mode, hash };
      await projectPrefs.record(opts.projectId, rec);
      log(`Live at ${out.url} (${Math.round((Date.now() - t0) / 1000)} s)`, "ok");
    }
    set({ status: "done", result: out, phase: "", fraction: null });
    return out;
  } catch (e) {
    const err = e as DeployError;
    const cancelled = signal.aborted;
    log(cancelled ? "Cancelled." : err.message, "error");
    if (err.hint && !cancelled) log(err.hint, "warn");
    set({ status: "error", error: { message: cancelled ? "Cancelled." : err.message, hint: cancelled ? undefined : err.hint }, phase: "", fraction: null });
    return null;
  } finally {
    controller = null;
  }
}

/** The project's source as a .zip, with a next.config and scripts that work outside Noveo. */
async function exportZip(ctx: DeployContext): Promise<DeployOutcome> {
  ctx.log("Packing the project as a .zip", "step");
  const files = forHost(await ctx.guest.source(ctx), ctx.log);
  const { download, zip } = await import("./archive"); // fflate, only when exporting
  const bytes = zip(files, ctx.name);
  const filename = `${ctx.name}.zip`;
  download(bytes, filename, "application/zip");
  ctx.log(`Saved ${filename} (${(bytes.length / 1024).toFixed(0)} KiB): unzip, then pnpm install && pnpm dev.`, "ok");
  return { url: filename };
}

export type ProviderInfo = {
  id: ProviderId;
  label: string;
  blurb: string;
  needsAccount: boolean;
  /**
   * Why it can't be offered from a tab, when it can't. Noveo has no servers, so a provider's
   * API must answer the browser (CORS). Checked 2026-12-12 with preflights from a page:
   * api.vercel.com allows any origin; api.cloudflare.com sends no CORS headers;
   * backboard.railway.com allows only https://railway.com. The code stays for the day they do.
   */
  blocked?: string;
};

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  // Pro: hosted by us on noveo.site (./noveo). The account is Noveo's own (src/account), not a token.
  noveo: { id: "noveo", label: "Noveo", blurb: "Hosted by us, with Pro", needsAccount: true },
  vercel: { id: "vercel", label: "Vercel", blurb: "Full Next.js", needsAccount: true },
  cloudflare: { id: "cloudflare", label: "Cloudflare", blurb: "Workers", needsAccount: true, blocked: "Cloudflare's API doesn't accept calls from a browser tab." },
  railway: { id: "railway", label: "Railway", blurb: "Node server", needsAccount: true, blocked: "Railway's API only accepts calls from railway.com." },
  zip: { id: "zip", label: "Download", blurb: "Source .zip", needsAccount: false },
};
/** ?deploy-fixture=all also offers the blocked targets, to check their flows. */
const showAll = () => { try { return new URLSearchParams(location.search).get("deploy-fixture") === "all"; } catch { return false; } };
/** The targets offered. */
export const offered = (): ProviderId[] => (["vercel", "cloudflare", "railway", "zip"] as ProviderId[]).filter((p) => showAll() || !PROVIDERS[p].blocked);
export const blockedProviders = (): ProviderId[] => (showAll() ? [] : (["cloudflare", "railway"] as ProviderId[]).filter((p) => PROVIDERS[p].blocked));
/** Every target the Deploy dialog shows; a blocked one works once the extension or a Relay can reach it (./reach). */
export const TARGETS: ProviderId[] = ["vercel", "cloudflare", "railway", "zip"];
/** Whether a target needs the extension or a Relay to deploy from here. */
export const needsBridge = (p: ProviderId) => !showAll() && !!PROVIDERS[p].blocked;
