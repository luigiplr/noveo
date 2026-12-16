// Links into the app from the public pages: /app?install=<spec> opens the package's page with
// its permission screen, /app?template=<slug> opens New project with that template picked, and
// /app?stack=<kind> (the platform pages, /build/<kind>) opens it with that stack picked.
// /app?github=<owner>/<repo>[&branch=<ref>] imports a repository once the factory is ready
// (gh.noveo.dev/owner/repo redirects here). /app?settings=agents (noveo.dev/agents) opens
// Settings on the Agents page. None acts by itself: this only keeps the request
// (and takes it out of the address bar) until the UI shows it. The relevant dialog reads it
// with usePendingLink and clears it when it opens.
import { useSyncExternalStore } from "react";
import { parseSource } from "./source";
import { parseRepo, type RepoPath } from "../githubRepo";

export type PendingLink =
  | { kind: "install"; spec: string }
  | { kind: "template"; slug: string }
  | { kind: "stack"; id: string }
  | { kind: "github"; repo: RepoPath }
  | { kind: "settings"; page: "agents" };

let pending: PendingLink | null = null;
const listeners = new Set<() => void>();
const set = (p: PendingLink | null) => { pending = p; for (const l of listeners) l(); };

const SLUG = /^[a-z0-9][a-z0-9-]{0,80}(?:\/[a-z0-9][a-z0-9-]{0,80})?$/;

/** Reads the supported query once, at start, and removes it from the address. */
export function captureDeepLink(loc: Pick<Location, "search" | "href"> = location) {
  const params = new URLSearchParams(loc.search);
  const install = params.get("install");
  const template = params.get("template");
  const stack = params.get("stack");
  const github = params.get("github");
  const settings = params.get("settings");
  const repo = github ? parseRepo(github) : null;
  const branch = params.get("branch");
  const validBranch = !branch || (branch.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(branch) && !branch.includes(".."));
  if (install && parseSource(install)) set({ kind: "install", spec: install.trim() });
  else if (repo && validBranch) set({ kind: "github", repo: { ...repo, ...(branch ? { branch } : {}) } });
  else if (template && SLUG.test(template)) set({ kind: "template", slug: template });
  else if (stack && /^[a-z0-9-]{1,40}$/.test(stack)) set({ kind: "stack", id: stack });
  else if (settings === "agents") set({ kind: "settings", page: "agents" });
  else return;
  params.delete("install");
  params.delete("template");
  params.delete("stack");
  params.delete("github");
  params.delete("branch");
  params.delete("settings");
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
