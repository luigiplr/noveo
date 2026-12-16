// Hands Noveo's tools (./tools.ts) to the agent of the browser this tab is open in, through
// WebMCP (./api.ts). On by default: the browser's agent can already click everything in the
// page, and the tools only do what those clicks do, in this tab. Settings → Computer → Agents
// turns it off. Other origins never see the tools (WebMCP's exposedTo stays empty).
import { useSyncExternalStore } from "react";
import { prefs } from "@/ui/factory/store";
import { findSurface, registerTools, type WebMcpShape } from "./api";

const PREF = "webMcp";
let on = prefs.get(PREF, true);
let live: AbortController | null = null;
let shape: WebMcpShape | null = null;
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };

/** Whether this browser has WebMCP at all. */
export const webMcpSupported = () => findSurface(globalThis as Parameters<typeof findSurface>[0]) !== null;

/** Registers the tools if the setting is on. Safe to call again. */
export async function startWebMcp(): Promise<void> {
  if (!on || live || !webMcpSupported()) return;
  const ctl = new AbortController();
  live = ctl;
  const { webTools } = await import("./tools");
  shape = await registerTools(globalThis as Parameters<typeof findSurface>[0], webTools, ctl.signal);
  changed();
}

function stopWebMcp() {
  live?.abort();
  live = null;
  shape = null;
  changed();
}

export function setWebMcpOn(next: boolean) {
  on = next;
  prefs.set(PREF, next);
  if (next) void startWebMcp(); else stopWebMcp();
  changed();
}

let last: { on: boolean; shape: WebMcpShape | null } = { on, shape };
/** The setting, and the WebMCP shape the tools went to (null while they aren't registered). */
export function useWebMcp(): { on: boolean; shape: WebMcpShape | null } {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => {
    if (last.on !== on || last.shape !== shape) last = { on, shape };
    return last;
  });
}
