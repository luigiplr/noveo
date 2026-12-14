// The agent's questions (ask_user): the question card waits for the person's answers, and a
// secret given there is stored for the project rather than told to the agent.
import { getState, nextId, set } from "./store";

let asking: { id: number; resolve: (answers: string[]) => void; reject: (e: Error) => void } | null = null;
/** Shows the agent's questions in the chat and resolves with the person's answers. */
export function askUser(questions: import("@/agent").AskQuestion[], signal?: AbortSignal): Promise<string[]> {
  asking?.reject(new DOMException("Replaced by newer questions", "AbortError"));
  const id = nextId();
  set({ question: { id, questions }, activity: "waiting for your answer" });
  const first = questions[0];
  if (first && document.visibilityState === "hidden") void import("../notify").then((n) => n.agentPing(first.question.slice(0, 200), "question")).catch(() => {});
  return new Promise<string[]>((resolve, reject) => {
    const done = () => { if (asking?.id === id) asking = null; if (getState().question?.id === id) set({ question: null }); };
    asking = { id, resolve: (a) => { done(); resolve(a); }, reject: (e) => { done(); reject(e); } };
    signal?.addEventListener("abort", () => { if (asking?.id === id) asking.reject(new DOMException("Stopped", "AbortError")); }, { once: true });
  });
}
/**
 * The person's answers to the open questions, one per question, in order. A secret's answer is
 * stored for the project (src/secrets.ts) here, and the agent gets only a note in its place.
 */
export async function answerQuestion(answers: string[]) {
  const qs = getState().question?.questions ?? [];
  if (qs.some((q) => q.secret)) {
    const { setSecret } = await import("@/secrets");
    answers = await Promise.all(answers.map(async (a, i) => {
      const name = qs[i]?.secret;
      if (!name) return a;
      if (!a.trim() || a === DECIDE) return `(not given: ${name} is not set)`;
      try { await setSecret(name, a.trim()); return `(saved as ${name}; read it as process.env.${name} in server code)`; }
      catch (e) { return `(not saved: ${(e as Error).message})`; }
    }));
  }
  asking?.resolve(answers);
}
/** The question card's "Decide for me". */
export const DECIDE = "No preference: decide for me.";

/** Questions are waiting for answers: what the person sends next answers them. */
export const questionOpen = () => asking !== null;
