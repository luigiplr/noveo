// Comments handed to the agent. They go as one chat message (src/comments/prompt.ts) and their
// pins show "working" until the turn that took them ends, then "addressed"; the person resolves
// them. Alone the message waits for a running turn to end, then starts its own (factory.ts send).
// In a shared session it goes through the room's queue (collab/session.ts ask), and this tab
// follows that ask until it has run.
import { getState as factoryState, onFactory, send } from "@/ui/factory";
import { ask, getCollab, onCollab } from "@/collab/session";
import { numbers } from "./model";
import { agentMessage } from "./prompt";
import { getComments, markThreads, meId, nameOf } from "./store";

/** Threads this tab is following through a turn. */
const tracked = new Set<string>();
let chain: Promise<unknown> = Promise.resolve();

const idle = () => new Promise<void>((resolve) => {
  if (!factoryState().busy) return resolve();
  const off = onFactory(() => { if (!factoryState().busy) { off(); resolve(); } });
});

/** Asks the agent to act on these threads. Returns why it couldn't, or null. */
export async function sendToAgent(ids: string[]): Promise<string | null> {
  const threads = getComments().threads.filter((t) => ids.includes(t.id) && t.status === "open");
  if (!threads.length) return null;
  const n = numbers(getComments().threads);
  const msg = agentMessage(threads, nameOf, (id) => n.get(id));
  const these = threads.map((t) => t.id);
  markThreads(these, "working");
  for (const id of these) tracked.add(id);
  const done = (mark: "addressed" | null) => { markThreads(these, mark); for (const id of these) tracked.delete(id); };

  if (getCollab().phase === "live") {
    const why = ask(msg.text, [], msg.files);
    if (why) { done(null); return why; }
    followAsk(msg.text, done);
    return null;
  }

  const run = async (): Promise<string | null> => {
    // Another turn may take the idle moment first (a queued chat message): wait for it too.
    for (let tries = 0; tries < 10; tries++) {
      await idle();
      const turn = send(msg.text, [], msg.files);
      // send marks the factory busy as soon as its turn starts (before its first await).
      if (factoryState().busy) {
        const why = await turn;
        done(why ? null : "addressed");
        return why;
      }
      const why = await turn;
      if (why) { done(null); return why; }
      await new Promise((r) => setTimeout(r, 300));
    }
    done(null);
    return "The agent is busy. Try again in a moment.";
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p.catch((e) => { console.warn("[comments] send", e); done(null); return "Couldn't send it to the agent."; });
}

/** Follows our ask through the room's queue: addressed once it has run, unmarked if it never did. */
function followAsk(text: string, done: (mark: "addressed" | null) => void) {
  const mine = getCollab().me?.id;
  const t = getCollab().turns;
  const all = [...t.queue, ...(t.running ? [t.running.ask] : [])].filter((a) => a.by.id === mine && a.text === text.trim());
  const id = all.sort((a, b) => b.at - a.at)[0]?.id;
  if (!id) { done(null); return; }
  let ran = false;
  const check = () => {
    const c = getCollab();
    if (c.phase !== "live") { off(); done(ran ? "addressed" : null); return; }
    if (c.turns.running?.ask.id === id) { ran = true; return; }
    if (c.turns.queue.some((a) => a.id === id)) return;
    off();
    done(ran ? "addressed" : null);
  };
  const off = onCollab(check);
  check();
}

let watching = false;
/**
 * A reload drops what this tab was following: a "working" mark of yours it doesn't follow
 * becomes "addressed" when the turn carried on after the reload ends, or goes if none does.
 */
export function watchStaleMarks() {
  if (watching) return;
  watching = true;
  const stale = () => getComments().threads.filter((t) => t.agent?.state === "working" && t.agent.by === meId() && !tracked.has(t.id)).map((t) => t.id);
  let busy = factoryState().busy;
  onFactory(() => {
    const b = factoryState().busy;
    if (b === busy) return;
    busy = b;
    if (!b && getCollab().phase !== "live") { const ids = stale(); if (ids.length) markThreads(ids, "addressed"); }
  });
  setTimeout(() => {
    if (factoryState().busy || getCollab().phase === "live") return;
    const ids = stale();
    if (ids.length) markThreads(ids, null);
  }, 20_000);
}
