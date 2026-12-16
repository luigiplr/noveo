// Agents on this computer (Claude Code, Cursor…) driving this tab through the Relay's MCP endpoint
// (apps/relay/src-tauri/src/mcp.rs). Only while the person has turned it on in Settings → Computer
// → Agents, this tab long-polls the Relay with signed requests (src/relay.ts) for the next call,
// runs it with the page's own functions (./tools.ts), and sends progress and the answer back.
// Nothing goes anywhere else. One tab takes calls at a time; the others are told it's busy.
// While a call runs, OutsideAgentBar says who is driving the tab and offers Stop.
import { useSyncExternalStore } from "react";
import { relayAgentsPost, relayPaired } from "@/relay";
import { answerBody, EXCLUSIVE, newTabId, parsePoll, progressBody, type AgentCall, type AgentTool } from "./protocol";

export type AgentsStatus = { enabled: boolean; port: number; listening: boolean; tabConnected: boolean };
type RunningCall = { id: number; tool: AgentTool; caller: string; startedAt: number };

/** The last call the bar showed, once it ended: kept until the person dismisses it, across reloads. */
export type FinishedCall = { tool: AgentTool; caller: string; ended: number; outcome: "done" | "stopped" | "failed" };
type State = { running: RunningCall[]; elsewhere: boolean; polling: boolean; last: FinishedCall | null };
const LAST_KEY = "noveo.agentLast";
function readLast(): FinishedCall | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(LAST_KEY) ?? "null") as FinishedCall | null;
    return v && typeof v.caller === "string" && typeof v.ended === "number" && EXCLUSIVE.has(v.tool) ? v : null;
  } catch { return null; }
}
let state: State = { running: [], elsewhere: false, polling: false, last: typeof sessionStorage === "undefined" ? null : readLast() };
const listeners = new Set<() => void>();
function patch(next: Partial<State>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

/** The calls running now, and whether another tab has the agents. */
export function useOutsideAgents(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/** A call ended: it leaves the running list, and a shown one (EXCLUSIVE) becomes the bar's last. */
function finish(id: number, call: { tool: AgentTool; caller: string }, outcome: FinishedCall["outcome"]) {
  const last = EXCLUSIVE.has(call.tool) ? { tool: call.tool, caller: call.caller, ended: Date.now(), outcome } : state.last;
  if (last !== state.last) try { sessionStorage.setItem(LAST_KEY, JSON.stringify(last)); } catch {}
  patch({ running: state.running.filter((r) => r.id !== id), last });
}

/** The person closed the bar's note about the last call. */
export function dismissLast() {
  try { sessionStorage.removeItem(LAST_KEY); } catch {}
  patch({ last: null });
}

const tab = newTabId();
const controllers = new Map<number, { ctl: AbortController; byPerson: boolean }>();
let loop: AbortController | null = null;

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal.removeEventListener("abort", done); r(); }
  signal.addEventListener("abort", done);
});

async function post<T>(path: string, value: unknown = {}, signal?: AbortSignal): Promise<T> {
  const r = await relayAgentsPost(path, value, signal);
  if (r.status === 404) throw new Error("Update the menu bar app to use agents.");
  if (!r.ok) throw new Error((await r.text().catch(() => "")).trim() || `Noveo Relay answered ${r.status}.`);
  return (await r.json()) as T;
}

function readStatus(v: unknown): AgentsStatus {
  const s = (v ?? {}) as { enabled?: unknown; port?: unknown; listening?: unknown; bridge?: { tab?: unknown } };
  return { enabled: s.enabled === true, port: typeof s.port === "number" ? s.port : 47837, listening: s.listening === true, tabConnected: s.bridge?.tab === true };
}

/** The Relay's agents setting; null without a paired, running Relay that knows them. */
export async function agentsStatus(): Promise<AgentsStatus | null> {
  if (!(await relayPaired())) return null;
  return post("/agents/status").then(readStatus).catch(() => null);
}

/** Turns agents on or off in the Relay, and this tab's channel with it. */
export async function setAgentsOn(on: boolean): Promise<AgentsStatus> {
  const status = readStatus(await post("/agents/enable", { on }));
  if (status.enabled) startBridge(); else stopBridge();
  return status;
}

/** On load: if the person left agents on, take calls again. Never probes an unpaired Relay. */
export async function resumeOutsideAgents(): Promise<void> {
  if (!(await relayPaired())) return;
  // The Relay may be starting or restarting (an update relaunches it) as this tab loads: keep
  // asking, less and less often, until it answers.
  for (let wait = 2000; ; wait = Math.min(wait * 2, 60_000)) {
    const status = await post("/agents/status").then(readStatus, () => null);
    if (status) { if (status.enabled) startBridge(); return; }
    await new Promise((r) => setTimeout(r, wait));
  }
}

/** The person pressed Stop on a call in the tab. */
export function stopCall(id: number) {
  const c = controllers.get(id);
  if (!c) return;
  c.byPerson = true;
  c.ctl.abort();
}

let localIds = 0;
/**
 * A call from the browser's own agent (src/webMcp): it shows in OutsideAgentBar like a Relay
 * call, and Stop aborts `ctl`. Null when it changes the project and another such call runs.
 * The returned function ends it; `stoppedByPerson` says whether Stop ended it.
 */
export function trackCall(tool: AgentTool, caller: string, ctl: AbortController): { done: () => void; stoppedByPerson: () => boolean } | null {
  if (EXCLUSIVE.has(tool) && state.running.some((r) => EXCLUSIVE.has(r.tool))) return null;
  // Negative ids keep clear of the Relay's, which count up from 1.
  const id = -++localIds;
  const entry = { ctl, byPerson: false };
  controllers.set(id, entry);
  patch({ running: [...state.running, { id, tool, caller, startedAt: Date.now() }] });
  return {
    done: () => { controllers.delete(id); finish(id, { tool, caller }, entry.byPerson ? "stopped" : "done"); },
    stoppedByPerson: () => entry.byPerson,
  };
}

function startBridge() {
  if (loop) return;
  const ctl = new AbortController();
  loop = ctl;
  patch({ polling: true });
  void run(ctl.signal).finally(() => { if (loop === ctl) { loop = null; patch({ polling: false, elsewhere: false }); } });
}

function stopBridge() {
  if (!loop) return;
  loop.abort();
  loop = null;
  for (const [id, c] of controllers) if (id > 0) c.ctl.abort();
  patch({ polling: false, elsewhere: false });
  void post("/agents/leave", { tab }).catch(() => {});
}

async function run(signal: AbortSignal) {
  let wait = 1000;
  while (!signal.aborted) {
    let next;
    try {
      next = parsePoll(await post("/agents/next", { tab }, signal));
      wait = 1000;
    } catch {
      if (signal.aborted) return;
      // The Relay stopped or restarted: try again, less and less often.
      await sleep(wait, signal);
      wait = Math.min(wait * 2, 30_000);
      continue;
    }
    switch (next.kind) {
      case "off": return;
      case "busy": patch({ elsewhere: true }); await sleep(15_000, signal); break;
      case "idle": if (state.elsewhere) patch({ elsewhere: false }); break;
      case "cancel": controllers.get(next.id)?.ctl.abort(); break;
      case "unknown": void answer(next.id, { ok: false, error: `This Noveo tab doesn't know ${next.tool}. Reload it.` }); break;
      case "call": if (state.elsewhere) patch({ elsewhere: false }); void handle(next.call); break;
    }
  }
}

const answer = (id: number, outcome: Parameters<typeof answerBody>[2]) => post("/agents/answer", answerBody(tab, id, outcome)).catch(() => {});

async function handle(call: AgentCall) {
  if (EXCLUSIVE.has(call.tool) && state.running.some((r) => EXCLUSIVE.has(r.tool))) {
    // The browser's own agent counts too (trackCall).
    return answer(call.id, { ok: false, error: "Noveo is busy with another request from an agent. Try again when it's done." });
  }
  const entry = { ctl: new AbortController(), byPerson: false };
  controllers.set(call.id, entry);
  patch({ running: [...state.running, { id: call.id, tool: call.tool, caller: call.caller, startedAt: Date.now() }] });
  let count = 0, ok = false;
  const progress = (message: string) => void post("/agents/progress", progressBody(tab, call.id, message, ++count)).catch(() => {});
  try {
    const { runTool } = await import("./tools");
    const outcome = await runTool(call, entry.ctl.signal, progress);
    ok = outcome.ok;
    await answer(call.id, entry.byPerson ? { ok: false, error: "The person stopped this in Noveo." } : outcome);
  } catch (e) {
    await answer(call.id, { ok: false, error: entry.byPerson ? "The person stopped this in Noveo." : e instanceof Error ? e.message : String(e) });
  } finally {
    controllers.delete(call.id);
    finish(call.id, call, entry.byPerson ? "stopped" : ok ? "done" : "failed");
  }
}
