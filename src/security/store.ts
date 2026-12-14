// The last security check, for the Deploy dialog, the Publish button and /security. One run
// at a time; the scanners (./index, with secretlint) load on the first check.
import { useSyncExternalStore } from "react";
import type { Report } from "./types";

export type SecurityState = {
  status: "idle" | "running" | "done" | "error";
  projectId: string | null;
  report: Report | null;
  error: string | null;
  /** "Deploy anyway" was chosen for this report. */
  waived: boolean;
};

let state: SecurityState = { status: "idle", projectId: null, report: null, error: null, waived: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<SecurityState>) => { state = { ...state, ...patch }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });

export const securityState = () => state;
export function useSecurity<T>(pick: (s: SecurityState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

let running: Promise<Report | null> | null = null;

/** Runs the check for the open project (or joins the one running). Null when it failed. */
export function checkSecurity(projectId: string): Promise<Report | null> {
  if (running && state.projectId === projectId) return running;
  set({ status: "running", projectId, error: null, waived: false, ...(state.projectId === projectId ? {} : { report: null }) });
  running = import("./index")
    .then((m) => m.runSecurityCheck())
    .then((report) => { if (state.projectId === projectId) set({ status: "done", report }); return report; })
    .catch((e) => {
      console.warn("[security] check failed:", e);
      if (state.projectId === projectId) set({ status: "error", error: "The security check didn't finish." });
      return null;
    })
    .finally(() => { running = null; });
  return running;
}

export const waiveSecurity = () => set({ waived: true });
export const mustFix = (r: Report | null) => r?.findings.filter((f) => f.level === "must") ?? [];
