// The deploy run's state: tiny and import-free, so the top bar's Deploy button can show a
// running deploy without loading the dialog, the deployers or any provider SDK.
import { useSyncExternalStore } from "react";
import type { DeployOutcome, LogLine, ProviderId } from "./types";

export type RunState = {
  status: "idle" | "running" | "done" | "error";
  provider: ProviderId | null;
  projectId: string | null;
  lines: LogLine[];
  phase: string;
  fraction: number | null;
  startedAt: number | null;
  result: DeployOutcome | null;
  error: { message: string; hint?: string } | null;
  /** Started by Keep in sync, not by a click. */
  auto: boolean;
};

let state: RunState = { status: "idle", provider: null, projectId: null, lines: [], phase: "", fraction: null, startedAt: null, result: null, error: null, auto: false };
const listeners = new Set<() => void>();
export function setRun(patch: Partial<RunState> | ((s: RunState) => Partial<RunState>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
export const useDeployRun = <T,>(pick: (s: RunState) => T) => useSyncExternalStore(subscribe, () => pick(state));
export const deployRun = () => state;

/** ?deploy-fixture: every deploy replays fixtures (./fixtures). Here so the light modules can ask. */
export const fixtureMode = () => {
  try { return new URLSearchParams(location.search).has("deploy-fixture"); } catch { return false; }
};
