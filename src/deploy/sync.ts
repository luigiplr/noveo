// Keep in sync: a project linked to a provider deploys again by itself after its files change,
// once things are quiet: the agent's turn is over, Linux is up, the build isn't broken, no
// deploy is running, and nothing has changed for a few seconds. Whether anything changed is the
// guest's fingerprint of the shipped files (Guest.fingerprint) against the one the live deploy
// was made from, so shell edits count, and a reload or a reopened project catches up.
// A failed sync is not retried until the files change again.
//
// The top bar feeds it the factory's state (DeployButton); everything heavy (the deployers,
// the guest) loads only when a sync runs.
import { accountState } from "@/account/session";
import { useSyncExternalStore } from "react";
import { deployRun, fixtureMode, type RunState } from "./state";
import { loadDeployEnv } from "./env";
import { credentials, deployKey, onCredentialsChange, projectPrefs, type CredentialProvider } from "./store";
import { targetConnected } from "./targets";
import type { ProjectDeployPrefs, ProviderId } from "./types";

export type SyncSnapshot = {
  projectId: string | null;
  projectName: string;
  filesRev: number;
  busy: boolean;
  buildError: string | null;
  linuxReady: boolean;
  run: RunState["status"];
};

export type SyncStatus = {
  projectId: string | null;
  provider: ProviderId | null;
  /** off: not linked. pending: changes wait (`wait` says on what, as a sentence). synced: live matches the files. */
  state: "off" | "pending" | "checking" | "deploying" | "synced" | "failed";
  wait?: string;
};

/** How long the files stay untouched before a sync starts. */
const QUIET_MS = 8000;

let snap: SyncSnapshot | null = null;
let link: ProjectDeployPrefs["link"] = null;
let linkFor: string | null = null;
let dirty = false;
let lastChange = 0;
let working = false;
let timer: ReturnType<typeof setTimeout> | undefined;

let status: SyncStatus = { projectId: null, provider: null, state: "off" };
const listeners = new Set<() => void>();
function setStatus(next: Partial<SyncStatus>) {
  status = { ...status, ...next };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status);

function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void tick(), ms);
}

/** Something may differ from the live deploy: check once things are quiet. */
function changed(at = Date.now()) {
  if (!link) return;
  dirty = true;
  lastChange = at;
  if (!working) setStatus({ state: "pending", wait: undefined });
}

async function load(projectId: string | null) {
  link = null;
  linkFor = projectId;
  dirty = false;
  setStatus({ projectId, provider: null, state: "off", wait: undefined });
  if (!projectId) return;
  const prefs = await projectPrefs.get(projectId);
  if (snap?.projectId !== projectId) return;
  link = prefs.link ?? null;
  if (!link) return;
  setStatus({ provider: link.provider });
  changed(0); // edits made while the tab was closed, or in another project's session
  schedule(0);
}

/** The factory's state, on every change that matters to a sync. */
export function feedSync(next: SyncSnapshot) {
  const prev = snap;
  snap = next;
  if (!prev || prev.projectId !== next.projectId) { void load(next.projectId); return; }
  if (next.filesRev !== prev.filesRev) changed();
  // A turn's shell commands write files without a filesRev bump: look again when it ends.
  else if (prev.busy && !next.busy) changed();
  // A deploy by hand to the linked provider: see whether it left the project in sync.
  else if (prev.run === "running" && next.run !== "running" && !deployRun().auto && deployRun().provider === link?.provider) changed(0);
  if (dirty) schedule(0);
}

// A sync that waited on an account goes once it's connected; a new database URL redeploys.
onCredentialsChange(() => { if (link && !working) { changed(0); schedule(0); } });

/** Link the project to `provider` (and sync now), or unlink it. */
export async function setSyncLink(projectId: string, provider: ProviderId | null) {
  const value = provider ? { provider, since: Date.now() } : null;
  await projectPrefs.patch(projectId, (p) => ({ ...p, link: value }));
  if (snap?.projectId !== projectId) return;
  link = value;
  linkFor = projectId;
  if (!value) { dirty = false; setStatus({ provider: null, state: "off", wait: undefined }); return; }
  setStatus({ provider: value.provider });
  changed(0);
  schedule(0);
}

async function tick() {
  const s = snap;
  if (!s?.projectId || !link || !dirty || working || linkFor !== s.projectId) return;
  const wait =
    !s.linuxReady && !fixtureMode() ? "Syncs once Linux is up" :
    s.busy ? "Syncs when fx is done" :
    s.buildError ? "Syncs once the build works" :
    s.run === "running" ? "Syncs after this deploy" : null;
  if (wait) { setStatus({ state: "pending", wait }); return; }
  const left = lastChange + QUIET_MS - Date.now();
  if (left > 0) { setStatus({ state: "pending", wait: undefined }); schedule(left); return; }

  const mine = link;
  const projectId = s.projectId;
  const still = () => link === mine && snap?.projectId === projectId;
  dirty = false;
  working = true;
  try {
    setStatus({ state: "checking", wait: undefined });
    const mod = await import("./index");
    const p = mine.provider;
    // Noveo hosting's "credential" is the Noveo account (src/account); the others, a saved token (./targets).
    if (!(await targetConnected(p))) { setStatus({ state: "pending", wait: `Connect ${mod.targetOf(p).label} to sync` }); return; }
    if (mod.needsBridge(p) && !(await (await import("./reach")).canReachBlocked())) { setStatus({ state: "pending", wait: "Sync needs the extension or Relay" }); return; }
    const guest = fixtureMode() ? (await import("./fixtures")).fixtureGuest : (await import("./guest")).linuxGuest;
    const { env } = await loadDeployEnv(projectId);
    const hash = await deployKey(await guest.fingerprint?.().catch(() => undefined), env);
    const prefs = await projectPrefs.get(projectId);
    if (!still()) return;
    if (hash && prefs.last[p]?.hash === hash) { setStatus({ state: "synced" }); return; }
    if (deployRun().status === "running") { dirty = true; return; } // a click got there first
    setStatus({ state: "deploying" });
    const name = prefs.names[p] ?? mod.nameFor(p, s.projectName);
    const out = await mod.runDeploy(p, { projectId, projectName: s.projectName, name, auto: true, hash });
    if (still()) setStatus({ state: out ? "synced" : "failed" });
  } catch {
    if (still()) setStatus({ state: "failed" });
  } finally {
    working = false;
    if (dirty) schedule(0);
  }
}
