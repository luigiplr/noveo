// Publish: the top bar's one-click deploy. The first publish picks a host in the Deploy dialog;
// after that the button updates the same place (./publishPlan). This keeps what the button
// shows: the project's last publish, and whether its files changed since.
//
// Whether anything changed is the guest's fingerprint of the shipped files against the one the
// live deploy was made from (as Keep in sync does, ./sync). It's taken once per burst of edits,
// when the agent's turn is over and Linux is up; until then an edit counts as a change.
import { accountState } from "@/account/session";
import { useSyncExternalStore } from "react";
import { changedSince, publishPlan, type PublishPlan } from "./publishPlan";
import { hostIds, targetConnected } from "./targets";
import { deployRun, fixtureMode, type RunState } from "./state";
import { loadDeployEnv } from "./env";
import { credentials, deployKey, onCredentialsChange, projectPrefs, type CredentialProvider } from "./store";
import type { ProjectDeployPrefs, ProviderId } from "./types";

export type PublishSnapshot = { projectId: string | null; filesRev: number; busy: boolean; linuxReady: boolean; run: RunState["status"] };
export type PublishState = { projectId: string | null; prefs: ProjectDeployPrefs | null; connected: Partial<Record<ProviderId, boolean>>; changed: boolean };

/** How long edits stay quiet before the fingerprint is taken. */
const QUIET_MS = 4000;

let snap: PublishSnapshot | null = null;
let state: PublishState = { projectId: null, prefs: null, connected: {}, changed: false };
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

const lastOf = (s: PublishState) => (s.prefs?.target ? s.prefs.last[s.prefs.target] : undefined);

/** The click's plan for the current project. */
export const planNow = (): PublishPlan => publishPlan(state.prefs, (p) => !!state.connected[p], undefined, hostIds());

async function load(projectId: string) {
  const hosts = hostIds();
  const [prefs, ...creds] = await Promise.all([
    projectPrefs.get(projectId).catch(() => null),
    // Noveo hosting's "credential" is the Noveo account (src/account), not a saved token (./targets).
    ...hosts.map((p) => targetConnected(p).catch(() => false)),
  ]);
  if (snap?.projectId !== projectId) return;
  const connected = Object.fromEntries(hosts.map((p, i) => [p, !!creds[i]]));
  set({ projectId, prefs, connected, changed: changedSince(lastOf({ ...state, prefs }), undefined, edited) });
}

function schedule(ms = QUIET_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => void check(), ms);
}

async function check() {
  const s = snap;
  const last = lastOf(state);
  if (!s?.projectId || !last || checking) return;
  // Asked again by the feed once these clear.
  if ((!s.linuxReady && !fixtureMode()) || s.busy || s.run === "running") return;
  checking = true;
  const projectId = s.projectId;
  try {
    const guest = fixtureMode() ? (await import("./fixtures")).fixtureGuest : (await import("./guest")).linuxGuest;
    const { env } = await loadDeployEnv(projectId);
    const key = await deployKey(await guest.fingerprint?.().catch(() => undefined), env);
    if (snap?.projectId !== projectId) return;
    if (key) edited = false;
    set({ changed: changedSince(lastOf(state), key, edited) });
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
    set({ projectId: next.projectId, prefs: null, changed: false });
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
    if (lastOf(state) && !state.changed) set({ changed: true });
    schedule();
  } else if ((prev.busy && !next.busy) || (!prev.linuxReady && next.linuxReady)) {
    schedule();
  }
}

onCredentialsChange(() => { if (snap?.projectId) void load(snap.projectId); });
