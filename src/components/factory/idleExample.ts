// Which example app the idle scene is drawing (paneField's idle cycle), so the DOM around it can
// name it. The scene tells this store as each morph starts; the idle state's address bar reads it.
import { useSyncExternalStore } from "react";
import { UIS } from "./paneShapes";

/** ui: an index into UIS. seconds: until the next one (0 when the scene holds still). at: when it started. */
export type IdleExample = { ui: number; seconds: number; at: number };

let shown: IdleExample = { ui: 0, seconds: 0, at: 0 };
const subs = new Set<() => void>();

export function showIdleExample(ui: number, seconds: number) {
  shown = { ui: ui % UIS.length, seconds, at: performance.now() };
  subs.forEach((f) => f());
}

export function useIdleExample(): IdleExample {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => shown);
}
