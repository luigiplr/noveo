// The agent's publish tool asks first (src/tools/publish.ts): each request waits here until the
// card above the composer (PublishRequestCard) answers it. Nothing goes out without a click;
// "Not now", a new chat or a stopped turn all answer no.
import { useSyncExternalStore } from "react";
import type { ProviderId, SiteEnv } from "./types";

export type PublishAsk =
  /** Publish (or update) to a connected target. */
  | { kind: "publish"; target: ProviderId; projectName: string; host: string; update: boolean; pick?: string[]; env?: SiteEnv; promote?: string }
  /** The target needs setting up in Publish first (an account, the Relay, a linked site). */
  | { kind: "setup"; target: ProviderId; projectName: string; reason: string };

type Request = PublishAsk & { id: number };
export type PublishAnswer = "publish" | "decline";

const waiting = new Map<number, (a: PublishAnswer) => void>();
let queue: Request[] = [];
let next = 1;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

/** Shows the card and waits for its answer. An aborted signal (the turn stopped) answers no. */
export function requestPublish(ask: PublishAsk, signal?: AbortSignal): Promise<PublishAnswer> {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve("decline"); return; }
    const id = next++;
    waiting.set(id, resolve);
    queue = [...queue, { ...ask, id }];
    emit();
    signal?.addEventListener("abort", () => answerPublish(id, "decline"), { once: true });
  });
}

export function answerPublish(id: number, answer: PublishAnswer) {
  const done = waiting.get(id);
  if (!done) return;
  waiting.delete(id);
  queue = queue.filter((r) => r.id !== id);
  emit();
  done(answer);
}

/** The oldest request still waiting, for the card. */
export const usePublishRequest = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => queue[0] ?? null);

/** Opens the Publish dialog (the top bar's DeployButton listens), for a target that needs setting up; detail { add: true } opens Add a site. */
export const OPEN_PUBLISH_EVENT = "noveo:open-publish";
