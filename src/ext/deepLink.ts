// Links into the app from the public pages: /app?install=<spec> opens the package's page with
// its permission screen, and /app?template=<slug> opens New project with that template picked.
// Neither does anything by itself: this only keeps the request (and takes it out of the address
// bar) until the UI shows it. The marketplace and New project dialogs read it with
// usePendingLink and clear it when they've opened.
import { useSyncExternalStore } from "react";
import { parseSource } from "./source";

export type PendingLink = { kind: "install"; spec: string } | { kind: "template"; slug: string };

let pending: PendingLink | null = null;
const listeners = new Set<() => void>();
const set = (p: PendingLink | null) => { pending = p; for (const l of listeners) l(); };

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}(?:\/[a-z0-9][a-z0-9-]{0,80})?$/;

/** Reads ?install= or ?template= once, at start, and removes it from the address. */
export function captureDeepLink(loc: Pick<Location, "search" | "href"> = location) {
  const params = new URLSearchParams(loc.search);
  const install = params.get("install");
  const template = params.get("template");
  if (install && parseSource(install)) set({ kind: "install", spec: install.trim() });
  else if (template && SLUG.test(template)) set({ kind: "template", slug: template });
  else return;
  params.delete("install");
  params.delete("template");
  try {
    const url = new URL(loc.href);
    url.search = params.toString();
    history.replaceState(history.state, "", url);
  } catch { /* the address keeps it; harmless */ }
}

export const pendingLink = () => pending;
export const clearPendingLink = () => set(null);
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const usePendingLink = () => useSyncExternalStore(subscribe, pendingLink, () => null);
