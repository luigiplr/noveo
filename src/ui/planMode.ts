// The composer's Plan toggle (and /plan): on until it is turned off. While a plan turn runs,
// planTurn() is true and the agent's tools refuse to change anything (src/plan.ts planGuard).
import { useSyncExternalStore } from "react";

let on = false;
let turn = false;
const listeners = new Set<() => void>();

export const planMode = () => on;
export function setPlanMode(next: boolean) {
  if (next === on) return;
  on = next;
  for (const l of listeners) l();
}
export const usePlanMode = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), planMode);

/** Whether the turn running now is a plan turn. */
export const planTurn = () => turn;
export const setPlanTurn = (next: boolean) => { turn = next; };
