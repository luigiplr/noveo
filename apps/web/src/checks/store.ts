// Check everything: diagnostics, the security check and the page audit side by side, each result
// kept as it lands so the dialog fills in group by group. One run at a time; the security half
// is the shared one (src/security/store.ts), so Publish sees the same report.
import { useSyncExternalStore } from "react";
import type { Parts, Outcome } from "./report";

type State = { projectId: string | null; running: boolean; parts: Parts };

let state: State = { projectId: null, running: false, parts: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });

export function useChecks<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

const settle = <T>(p: Promise<T>): Promise<Outcome<T>> =>
  p.then((value) => ({ ok: true as const, value }), (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));

let running: Promise<Parts> | null = null;

/** Runs all three for the open project (or joins the run going). */
export function checkEverything(projectId: string): Promise<Parts> {
  if (running && state.projectId === projectId) return running;
  set({ projectId, running: true, parts: {} });
  const land = <K extends keyof Parts>(key: K, p: Promise<NonNullable<Parts[K]>>) =>
    p.then((o) => { if (state.projectId === projectId) set({ parts: { ...state.parts, [key]: o } }); return o; });
  // The audit reads the page as it is; diagnostics reloads it, so it waits for the audit first.
  const audit = settle(import("@/ui/audit").then((m) => m.runAudit()).then(({ route, violations }) => ({ route, violations })));
  const all = Promise.all([
    land("access", audit),
    land("code", settle(import("@/ui/factory/previewCheck").then((m) => m.diagnose({ before: audit })))),
    land("security", settle(import("@/security/store").then((m) => m.checkSecurity(projectId)).then((r) => r ?? Promise.reject(new Error("The security check didn't finish."))))),
  ]);
  running = all
    .then(([access, code, security]) => ({ access, code, security }))
    .finally(() => { running = null; if (state.projectId === projectId) set({ running: false }); });
  return running;
}
