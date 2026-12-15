// Sites that update by themselves (./sites.ts `updates`): "change" (Keep in sync) deploys again
// after the files change and things are quiet; "turn" deploys when the agent's turn ends with
// something changed. Both wait for: Linux up, the build not broken, no deploy running, and (for
// "change") nothing changed for a few seconds. Whether anything changed is the guest's
// fingerprint of the shipped files (and the site's variables) against the one its live deploy
// was made from, so shell edits count, and a reload or a reopened project catches up. A failed
// sync is not retried until the files change again. Production never syncs on every change.
//
// The top bar feeds it the factory's state (DeployButton); everything heavy (the deployers,
// the guest) loads only when a sync runs.
import { useSyncExternalStore } from "react";
import { deployRun, fixtureMode, type RunState } from "./state";
import { loadDeployEnv } from "./env";
import { liveOf, sitesOf, updatesAllowed } from "./sites";
import { deployKey, onCredentialsChange, onSitesChange, projectPrefs } from "./store";
import { targetConnected } from "./targets";
import type { Site } from "./types";

export type SyncSnapshot = {
  projectId: string | null;
  projectName: string;
  filesRev: number;
  busy: boolean;
  buildError: string | null;
  linuxReady: boolean;
  run: RunState["status"];
};

type SyncState = "off" | "pending" | "checking" | "deploying" | "synced" | "failed";
export type SyncStatus = {
  projectId: string | null;
  /** The project's sites that update by themselves, each with its state, and what a pending one waits on. */
  sites: Record<string, { state: SyncState; wait?: string }>;
  /** The button's summary: the busiest state among them ("off" with none). */
  state: SyncState;
  wait?: string;
};

/** How long the files stay untouched before a "change" site syncs. */
const QUIET_MS = 8000;
/** After a turn ends, a short pause for the last writes. */
const TURN_MS = 1500;

let snap: SyncSnapshot | null = null;
let auto: Site[] = [];
let autoFor: string | null = null;
let dirty = false;
let turnEnded = false;
/** The first check after a project opens looks at every site, "turn" ones included, without deploying those. */
let checkAll = false;
let lastChange = 0;
let working = false;
let timer: ReturnType<typeof setTimeout> | undefined;

let status: SyncStatus = { projectId: null, sites: {}, state: "off" };
const listeners = new Set<() => void>();
const ORDER: SyncState[] = ["off", "synced", "pending", "checking", "failed", "deploying"];
function setSite(id: string, next: { state: SyncState; wait?: string }) {
  const sites = { ...status.sites, [id]: next };
  const top = Object.values(sites).reduce<{ state: SyncState; wait?: string }>((a, b) => (ORDER.indexOf(b.state) > ORDER.indexOf(a.state) ? b : a), { state: "off" });
  status = { ...status, sites, state: top.state, wait: top.wait };
  for (const l of listeners) l();
}
function reset(projectId: string | null, sites: Site[]) {
  // Nothing known to be waiting until the first check says so.
  status = { projectId, sites: Object.fromEntries(sites.map((s) => [s.id, { state: "synced" }])), state: sites.length ? "synced" : "off" };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useSyncStatus = () => useSyncExternalStore(subscribe, () => status);

function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void tick(), ms);
}

/** Something may differ from the live deploys: check once things are quiet. */
function changed(at = Date.now()) {
  if (!auto.length) return;
  dirty = true;
  lastChange = at;
}

async function load(projectId: string | null) {
  auto = [];
  autoFor = projectId;
  dirty = false;
  reset(projectId, []);
  if (!projectId) return;
  const sites = sitesOf(await projectPrefs.get(projectId));
  if (snap?.projectId !== projectId) return;
  auto = sites.filter((s) => s.updates !== "click" && updatesAllowed(s.env, s.updates));
  reset(projectId, auto);
  if (!auto.length) return;
  checkAll = true;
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
  if (prev.busy && !next.busy) { turnEnded = true; changed(); }
  // A deploy by hand to a site that syncs: see whether it left the project in sync.
  else if (prev.run === "running" && next.run !== "running" && !deployRun().auto && auto.some((s) => s.id === deployRun().siteId)) changed(0);
  if (dirty) schedule(turnEnded ? TURN_MS : 0);
}

// A sync that waited on an account goes once it's connected; a new database URL redeploys.
onCredentialsChange(() => { if (auto.length && !working) { changed(0); schedule(0); } });
onSitesChange((projectId) => { if (snap?.projectId === projectId && !working) void load(projectId); });

async function tick() {
  const s = snap;
  if (!s?.projectId || !auto.length || !dirty || working || autoFor !== s.projectId) return;
  const wait =
    !s.linuxReady && !fixtureMode() ? "Syncs once Linux is up" :
    s.busy ? "Syncs when fx is done" :
    s.buildError ? "Syncs once the build works" :
    s.run === "running" ? "Syncs after this deploy" : null;
  if (wait) { for (const site of auto) setSite(site.id, { state: "pending", wait }); return; }
  const left = lastChange + QUIET_MS - Date.now();
  // "change" sites wait for quiet; a turn's end lets "turn" sites go now (the first check looks at them too).
  const ready = auto.filter((x) => x.updates === "turn" ? turnEnded || checkAll : left <= 0);
  for (const x of auto) if (!ready.includes(x)) setSite(x.id, { state: "pending", wait: x.updates === "turn" ? "Updates after the agent's turn" : undefined });
  if (!ready.length) { if (left > 0) schedule(left); return; }

  const projectId = s.projectId;
  const mine = auto;
  const still = () => auto === mine && snap?.projectId === projectId;
  if (ready.length === auto.length || left <= 0) dirty = false;
  const endedTurn = turnEnded;
  turnEnded = false;
  checkAll = false;
  working = true;
  try {
    const mod = await import("./index");
    const guest = fixtureMode() ? (await import("./fixtures")).fixtureGuest : (await import("./guest")).linuxGuest;
    const fingerprint = await guest.fingerprint?.().catch(() => undefined);
    for (const site of ready) {
      if (!still()) return;
      setSite(site.id, { state: "checking" });
      // Noveo hosting's "credential" is the Noveo account (src/account); the others, a saved token (./targets).
      if (!(await targetConnected(site.provider))) { setSite(site.id, { state: "pending", wait: `Connect ${mod.targetOf(site.provider).label} to sync` }); continue; }
      if (mod.needsBridge(site.provider) && !(await (await import("./reach")).canReachBlocked())) { setSite(site.id, { state: "pending", wait: "Sync needs the extension or Relay" }); continue; }
      const hash = await deployKey(fingerprint, (await loadDeployEnv(projectId, site)).env);
      const fresh = (await projectPrefs.sites(projectId)).find((x) => x.id === site.id);
      if (!fresh || !still()) return;
      if (hash && liveOf(fresh)?.hash === hash) { setSite(site.id, { state: "synced" }); continue; }
      // Opened with changes since: a "turn" site waits for the agent's next turn.
      if (site.updates === "turn" && !endedTurn) { setSite(site.id, hash ? { state: "pending", wait: "Updates after the agent's turn" } : { state: "synced" }); continue; }
      setSite(site.id, { state: "deploying" });
      const out = await mod.publishSite(projectId, site.id, { projectName: s.projectName, auto: true, hash });
      if (still()) setSite(site.id, { state: out ? "synced" : "failed" });
    }
  } catch {
    if (still()) for (const site of ready) if (status.sites[site.id]?.state !== "synced") setSite(site.id, { state: "failed" });
  } finally {
    working = false;
    if (dirty) schedule(0);
  }
}

