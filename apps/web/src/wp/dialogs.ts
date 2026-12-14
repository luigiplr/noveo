// Which WordPress dialog is open (one at a time), outside React so menus and toolbars can open one.
import { useSyncExternalStore } from "react";
import type { PhpVersion } from "./protocol";

export type WpDialog =
  /** New project; `template` (a hub slug, from /app?template=) starts it on that template, and
   *  `stack` (a kind's id, from /app?stack=) picks that stack. */
  | { kind: "new"; template?: string; stack?: string }
  | { kind: "restore"; name?: string; php?: PhpVersion }
  | { kind: "connect"; name?: string; php?: PhpVersion; newProject: boolean }
  | { kind: "push" }
  | null;

let open: WpDialog = null;
const listeners = new Set<() => void>();
export function openWpDialog(d: WpDialog) {
  open = d;
  for (const l of listeners) l();
}
export function useWpDialog(): WpDialog {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => open);
}
