// Publish: the top bar's one-click deploy. The first publish picks a host in the Publish dialog,
// which makes the project's first site; after that the button updates its default site
// (./sites.ts primaryOf) and the card lists every site. This keeps what they show: the sites,
// whose host is connected, and which sites' files changed since their last deploy.
//
// Whether anything changed is the guest's fingerprint of the shipped files (and the site's
// variables) against the one its live deploy was made from (as Keep in sync does, ./sync). It's
// taken once per burst of edits, when the agent's turn is over and Linux is up; until then an
// edit counts as a change.
import { useSyncExternalStore } from "react";
import { changedSince } from "./publishPlan";
import { liveOf, publishPlan, sitesOf, type PublishPlan } from "./sites";
import { hostIds, targetConnected } from "./targets";
import { deployRun, fixtureMode, type RunState } from "./state";
import { loadDeployEnv } from "./env";
import { deployKey, onCredentialsChange, onSitesChange, projectPrefs } from "./store";
import type { ProviderId, Site } from "./types";

export type PublishSnapshot = { projectId: string | null; filesRev: number; busy: boolean; linuxReady: boolean; run: RunState["status"] };
export type PublishState = {
  projectId: string | null;
  /** Null until read. */
  sites: Site[] | null;
  primary: string | null;
  connected: Partial<Record<ProviderId, boolean>>;
  /** Per site id: its files (or variables) changed since its live deploy. */
  changed: Record<string, boolean>;
};

/** How long edits stay quiet before the fingerprint is taken. */
const QUIET_MS = 4000;

let snap: PublishSnapshot | null = null;
let state: PublishState = { projectId: null, sites: null, primary: null, connected: {}, changed: {} };
let edited = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let checking = false;

const listeners = new Set<() => void>();
function set(patch: Partial<PublishState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const usePublish = () => useSyncExternalStore(subscribe, () => state);
export const publishState = () => state;

/** The plan for the button's state: open the picker, or update the default site. */
export const planOf = (s: PublishState): PublishPlan => publishPlan(s.sites ?? [], s.primary, (p) => !!s.connected[p], undefined, hostIds());
export const planNow = (): PublishPlan => planOf(state);

/** Every site assumed changed when an edit was seen and nothing could be measured yet. */
const assumeChanged = (sites: Site[], prev: Record<string, boolean>) => Object.fromEntries(sites.map((s) => [s.id, prev[s.id] ?? changedSince(liveOf(s), undefined, edited)]));

async function load(projectId: string) {
  const prefs = await projectPrefs.get(projectId).catch(() => null);
  const sites = sitesOf(prefs);
  const providers = [...new Set([...hostIds(), ...sites.map((s) => s.provider)])];
  // Noveo hosting's "credential" is the Noveo account (src/account), not a saved token (./targets).
  const creds = await Promise.all(providers.map((p) => targetConnected(p).catch(() => false)));
  if (snap?.projectId !== projectId) return;
  set({ projectId, sites, primary: prefs?.primary ?? null, connected: Object.fromEntries(providers.map((p, i) => [p, !!creds[i]])), changed: assumeChanged(sites, state.projectId === projectId ? state.changed : {}) });
}

function schedule(ms = QUIET_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => void check(), ms);
}

async function check() {
  const s = snap;
  const sites = state.sites?.filter((x) => liveOf(x)) ?? [];
  if (!s?.projectId || !sites.length || checking) return;
  // Asked again by the feed once these clear.
  if ((!s.linuxReady && !fixtureMode()) || s.busy || s.run === "running") return;
  checking = true;
  const projectId = s.projectId;
  try {
    const guest = fixtureMode() ? (await import("./fixtures")).fixtureGuest : (await import("./guest")).linuxGuest;
    const fingerprint = await guest.fingerprint?.().catch(() => undefined);
    const changed: Record<string, boolean> = {};
    for (const site of sites) {
      const key = await deployKey(fingerprint, (await loadDeployEnv(projectId, site)).env);
      changed[site.id] = changedSince(liveOf(site), key, edited);
    }
    if (snap?.projectId !== projectId) return;
    if (fingerprint) edited = false;
    set({ changed });
  } finally {
    checking = false;
  }
}

/** The factory's state, on every change that matters (the top bar's button feeds it). */
export function feedPublish(next: PublishSnapshot) {
  const prev = snap;
  snap = next;
  if (!next.projectId) return;
  if (!prev || prev.projectId !== next.projectId) {
    edited = false;
    set({ projectId: next.projectId, sites: null, primary: null, changed: {} });
    void load(next.projectId).then(() => schedule(0));
    return;
  }
  if (prev.run === "running" && next.run !== "running") {
    // A publish (by click or by Keep in sync) leaves a new record; a failed one leaves the old.
    if (next.run === "done" && deployRun().projectId === next.projectId) edited = false;
    void load(next.projectId).then(() => schedule(0));
    return;
  }
  if (next.filesRev !== prev.filesRev) {
    edited = true;
    const sites = state.sites ?? [];
    if (sites.some((x) => liveOf(x) && !state.changed[x.id])) set({ changed: Object.fromEntries(sites.map((x) => [x.id, !!liveOf(x)])) });
    schedule();
  } else if ((prev.busy && !next.busy) || (!prev.linuxReady && next.linuxReady)) {
    schedule();
  }
}

onCredentialsChange(() => { if (snap?.projectId) void load(snap.projectId); });
onSitesChange((projectId) => { if (snap?.projectId === projectId) void load(projectId).then(() => schedule(0)); });
