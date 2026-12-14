// One-click deploy from the tab: the targets, the run (one at a time, it keeps going when
// the dialog closes) and a small store the dialog reads. No Noveo backend: every call goes
// from this page to the provider's API with the browser's own fetch (src/net.ts), with the
// user's own token from IndexedDB (./store). The run's state is in ./state.
import { netFetch } from "@/net";
import { fixtureGuest, fixtureNet, fixtureMode } from "./fixtures";
import { slug } from "./source";
import { deployRun, setRun as set } from "./state";
import { loadDeployEnv } from "./env";
import { envNames, envSummary } from "./envVars";
import { credentials, deployKey, projectPrefs, type CredentialProvider } from "./store";
import { deployTargets, targetOf, type DeployTarget } from "./targets";
import { DeployError, type DeployContext, type DeployOutcome, type DeployRecord, type LogLevel, type ProviderId } from "./types";

export type { ProviderId } from "./types";
export { deployRun, useDeployRun, type RunState } from "./state";

let controller: AbortController | null = null;
export const cancelDeploy = () => controller?.abort();
export const resetDeploy = () => { if (deployRun().status !== "running") set({ status: "idle", lines: [], result: null, error: null, phase: "", fraction: null }); };

/** The network the deployers use: the browser's own fetch, or the fixture (?deploy-fixture). */
export const deployNet = (): typeof fetch => (fixtureMode() ? fixtureNet : netFetch);

/** Name rules per provider (each target's nameMax): Vercel ≤100, Worker names ≤63, Railway is free-form. */
export const nameFor = (provider: ProviderId, projectName: string) => slug(projectName, targetOf(provider).nameMax);

/** `hash`: the deployKey Keep in sync already took (./sync); otherwise it is taken here. */
export async function runDeploy(provider: ProviderId, opts: { projectId: string; projectName: string; name: string; auto?: boolean; hash?: string }): Promise<DeployOutcome | null> {
  if (deployRun().status === "running") return null;
  controller = new AbortController();
  const signal = controller.signal;
  const t0 = Date.now();
  const target = targetOf(provider);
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
    if (target.host) {
      const { env, fieldOverridden } = await loadDeployEnv(opts.projectId);
      ctx.env = env;
      const summary = envSummary(envNames(env));
      if (summary) log(summary);
      if (fieldOverridden) log("DATABASE_URL comes from the project's secrets, not the database URL in Publish.", "warn");
    }
    // Taken before the files are read: a change made during the deploy makes it stale.
    const hash = !target.host ? undefined : opts.hash ?? (await deployKey(await ctx.guest.fingerprint?.().catch(() => undefined), ctx.env));
    let cred: unknown;
    // Noveo hosting signs in with the Noveo account (./targets `account`); its API answers a missing sign-in.
    if (target.needsAccount && !target.account) {
      const p = provider as CredentialProvider;
      const saved = await credentials.get(p);
      if (!saved) throw new DeployError(`Connect your ${target.label} account first.`);
      // A sign-in's access token, renewed first when it is close to expiry (./signIn).
      cred = await (await import("./signIn")).freshCredential(p, saved);
    }
    // Each target's code (and its provider's SDK) loads only when it deploys (./targets).
    const out: DeployOutcome = await target.deploy(ctx, cred);
    if (target.host) {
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

export type ProviderInfo = Pick<DeployTarget, "id" | "label" | "blurb" | "needsAccount" | "blocked">;
export { deployTargets, targetOf, type DeployTarget } from "./targets";

/** ?deploy-fixture=all also offers the blocked targets, to check their flows. */
const showAll = () => { try { return new URLSearchParams(location.search).get("deploy-fixture") === "all"; } catch { return false; } };
/** Every target the Deploy dialog shows, in registry order; a blocked one works once the extension or a Relay can reach it (./reach). */
export const targetIds = (): ProviderId[] => deployTargets.ids();
/** The targets offered. */
export const offered = (): ProviderId[] => targetIds().filter((p) => showAll() || !targetOf(p).blocked);
export const blockedProviders = (): ProviderId[] => (showAll() ? [] : targetIds().filter((p) => targetOf(p).blocked));
/** Whether a target needs the extension or a Relay to deploy from here. */
export const needsBridge = (p: ProviderId) => !showAll() && !!targetOf(p).blocked;
