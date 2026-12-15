// The deploy run's state: tiny and import-free, so the top bar's Publish button can show a
// running deploy without loading the dialog, the deployers or any provider SDK. One deploy runs
// at a time (the guest builds one app at a time); others wait in `queue` and go in order.
import { useSyncExternalStore } from "react";
import type { DeployOutcome, LogLine, ProviderId } from "./types";

export type RunState = {
  status: "idle" | "running" | "done" | "error";
  provider: ProviderId | null;
  projectId: string | null;
  /** The site it publishes (src/deploy/sites.ts); null for a download. */
  siteId: string | null;
  /** What it does: a fresh build, Promote (another site's deploy goes live here), or Roll back. */
  action: "deploy" | "promote" | "rollback";
  lines: LogLine[];
  phase: string;
  fraction: number | null;
  startedAt: number | null;
  result: DeployOutcome | null;
  error: { message: string; hint?: string; code?: "drops" | "human" } | null;
  /** Started by Keep in sync or an agent turn ending, not by a click. */
  auto: boolean;
  /** Sites waiting their turn: `${projectId}:${siteId}`. */
  queue: string[];
};

let state: RunState = { status: "idle", provider: null, projectId: null, siteId: null, action: "deploy", lines: [], phase: "", fraction: null, startedAt: null, result: null, error: null, auto: false, queue: [] };
const listeners = new Set<() => void>();
export function setRun(patch: Partial<RunState> | ((s: RunState) => Partial<RunState>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useDeployRun = <T,>(pick: (s: RunState) => T) => useSyncExternalStore(subscribe, () => pick(state));
export const deployRun = () => state;

/** A site's part of the run: running, waiting, the last result here, or nothing. */
export type SiteRun = "running" | "queued" | "done" | "error" | null;
export const siteRunOf = (s: RunState, projectId: string, siteId: string): SiteRun =>
  s.queue.includes(`${projectId}:${siteId}`) ? "queued" : s.projectId === projectId && s.siteId === siteId && s.status !== "idle" ? s.status : null;

/** ?deploy-fixture: every deploy replays fixtures (./fixtures). Here so the light modules can ask. */
export const fixtureMode = () => {
  try { return new URLSearchParams(location.search).has("deploy-fixture"); } catch { return false; }
};
