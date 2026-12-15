// The chat's status line while a turn runs: every few steps, or after a while with something new,
// a small model on the same source (Haiku, GPT luna, Gemini flash-lite, at low effort) reads
// what the agent did so far and says in a few words what it's doing. The main agent never sees it.
import { useSyncExternalStore } from "react";
import type { ModelRoute } from "@/agent";
import type { ChatItem } from "./factory";
import type { ModelSettings } from "./settings";
import { knownModels } from "./modelList";

/** New steps that call for a fresh line (Claude Code reminds its agent after 5 quiet steps). */
const STEPS = 5;
/** Or this long with anything new (Claude Code's reminder waits 60 s; a status line can't). */
const QUIET_MS = 20_000;
/** Never sooner than this after the last line, nor before the turn is this old. */
const MIN_GAP_MS = 8_000;

const INSTRUCTIONS = `You write the status line of a coding agent's chat. From what it was asked and its steps so far, say what it is doing right now, in 3 to 8 words, present progressive, like "Wiring the timer to the sets list". With only the ask to go on, say how it is starting, like "Sketching the tip calculator". Plain, warm words for a non-programmer, no file paths unless they matter, nothing alarming, no quotes, no trailing punctuation. Answer with the line only. If a current line is given and the agent is still on that same task, answer with the current line exactly as it is; write a new one only when the work has moved on.`;

let line: string | null = null;
const listeners = new Set<() => void>();
const publish = (next: string | null) => {
  if (next === line) return;
  line = next;
  for (const l of listeners) l();
};

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const read = () => line;

/** The current status line, or null before the first one. */
export function useTurnStatus(): string | null {
  return useSyncExternalStore(subscribe, read);
}

/** The smallest model of the chat model's own family that the source offers, or the chat model itself. */
function smallModel(s: Pick<ModelSettings, "preset" | "baseUrl" | "model">): string {
  const model = s.model.trim();
  const ids = knownModels(s) ?? [];
  // Keep the source's naming: "anthropic/claude-…" on a gateway, "claude-…" direct.
  const prefix = model.includes("/") ? model.slice(0, model.lastIndexOf("/") + 1) : "";
  const pick = (test: RegExp) => ids.filter((id) => test.test(id) && id.startsWith(prefix)).sort(byVersion).at(-1);
  if (/claude/i.test(model)) return pick(/claude-haiku/i) ?? `${prefix}claude-haiku-5${prefix ? "." : "-"}5`;
  if (/gpt|openai|\bo\d/i.test(model)) return pick(/luna/i) ?? pick(/gpt-[\d.]+-mini/i) ?? model;
  if (/gemini/i.test(model)) return pick(/flash-lite/i) ?? pick(/flash/i) ?? model;
  return model;
}

/** Older first: "claude-haiku-4-5" before "claude-haiku-5-5"; dated snapshots before the alias. */
function byVersion(a: string, b: string) {
  const v = (id: string) => (id.match(/\d+/g) ?? []).map(Number).filter((n) => n < 1000);
  const [x, y] = [v(a), v(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
  return b.length - a.length;
}

const tail = (t: string, n: number) => (t.length > n ? "…" + t.slice(-n) : t);

/** The turn as the small model reads it: the ask, then its latest steps, briefly. */
function digest(items: ChatItem[]): string {
  const lines: string[] = [];
  for (const c of items) {
    if (c.kind === "user") lines.push(`Asked: ${c.text.slice(0, 400)}`);
    else if (c.kind === "thought") lines.push(`Thinking: ${tail(c.text, 500)}`);
    else if (c.kind === "agent") lines.push(`Said: ${tail(c.text, 300)}`);
    else if (c.kind === "tool") lines.push(`${c.state === "run" ? "Running" : "Ran"} ${c.name} ${c.arg.slice(0, 120)}`.trim());
  }
  // The ask and the newest steps: what it is doing now matters, not the whole history.
  return [lines[0], ...lines.slice(1).slice(-14)].filter(Boolean).join("\n");
}

/**
 * Watches a running turn until the returned stop is called. `items` reads the turn's chat
 * items (its prompt first). Failures are quiet: the line keeps its last words or the activity.
 */
export function watchTurn(route: ModelRoute, settings: ModelSettings, items: () => ChatItem[]): () => void {
  const model = smallModel(settings);
  // Short turns keep their local activity line and make no extra model request. A longer turn
  // gets its first generated line after MIN_GAP_MS, then fresh lines as its steps move on.
  let lastAt = Date.now();
  let first = true;
  let seen = 0;
  let asking: AbortController | null = null;
  let stopped = false;
  publish(null);

  const steps = () => items().filter((c) => c.kind === "tool" || c.kind === "thought" || c.kind === "agent").length;
  const tick = async () => {
    if (stopped || asking) return;
    const now = Date.now();
    const n = steps();
    const fresh = n - seen;
    if (!first) {
      if (fresh <= 0 || now - lastAt < MIN_GAP_MS) return;
      if (fresh < STEPS && now - lastAt < QUIET_MS) return;
    } else if (now - lastAt < MIN_GAP_MS) return;
    first = false;
    asking = new AbortController();
    seen = n;
    lastAt = now;
    try {
      const { askSmall } = await import("@/agent");
      // The current line goes along so the same task keeps the same words (and its timer).
      const input = line ? `${digest(items())}\n\nCurrent line: ${line}` : digest(items());
      const text = await askSmall(route, model, INSTRUCTIONS, input, asking.signal);
      const said = text.split("\n").find((l) => l.trim())?.trim().replace(/^["'“]|["'”.…]+$/g, "") ?? "";
      if (!stopped && said && said.length <= 90) publish(said);
    } catch {
      // A refused or failed ask leaves the line as it was.
    } finally {
      asking = null;
    }
  };
  const timer = setInterval(() => void tick(), 2_000);
  return () => {
    stopped = true;
    clearInterval(timer);
    asking?.abort();
    publish(null);
  };
}
