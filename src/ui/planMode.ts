// The composer's mode (the picker next to the model, /plan and /ask, ⌘. to cycle):
// Build changes the project; Plan and Ask only look. Plan answers with a plan card,
// Ask answers in words. The mode stays until it is changed. While a Plan or Ask turn runs,
// turnMode() says so and the agent's tools refuse to change anything (src/plan.ts planGuard).
import { useSyncExternalStore } from "react";
import type { ChatMode } from "@/plan";

export type { ChatMode };
export const MODES: readonly ChatMode[] = ["build", "plan", "ask"];

let on: ChatMode = "build";
let turn: ChatMode = "build";
const listeners = new Set<() => void>();

export const chatMode = () => on;
export function setChatMode(next: ChatMode) {
  if (next === on) return;
  on = next;
  for (const l of listeners) l();
}
/** The next mode, for the shortcut. */
export const cycleChatMode = () => setChatMode(MODES[(MODES.indexOf(on) + 1) % MODES.length]!);
export const useChatMode = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), chatMode);

/** The mode of the turn running now ("build" between turns). */
export const turnMode = () => turn;
export const setTurnMode = (next: ChatMode) => { turn = next; };
