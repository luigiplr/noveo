// What the comments layer last saw in the preview: the page's route, and which of its threads
// have lost their element (detached: listed, not floating). The list reads it.
import { useSyncExternalStore } from "react";

type Placement = { route: string | null; detached: ReadonlySet<string> };
let state: Placement = { route: null, detached: new Set() };
const listeners = new Set<() => void>();

export function setPlacement(route: string | null, detached: Set<string>) {
  const same = route === state.route && detached.size === state.detached.size && [...detached].every((id) => state.detached.has(id));
  if (same) return;
  state = { route, detached };
  for (const l of listeners) l();
}
export const getPlacement = () => state;
export function usePlacement(): Placement {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => state);
}
