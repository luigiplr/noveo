// Plan and Ask modes: turns that look at the project and answer, a plan or in words, instead
// of changing it.
// The pieces that need no browser live here, so scripts/plan.test.mjs can test them in Node:
// the turn's note to the agent, the parser for the checklist it answers with, the prompt that
// builds a plan, and the guard that keeps a plan turn read-only. The toggle's state is in
// src/ui/planMode.ts; the card is src/components/factory/chat/PlanCard.tsx.

/** The composer's modes: Build changes the project, Plan and Ask only look. */
export type ChatMode = "build" | "plan" | "ask";

/** Put before the person's ask in a plan turn (the system prompt stays as it is). */
const PLAN_NOTE = `Plan mode: inspect the project as you need (read and list files, look at the preview, search the docs), but change nothing. Then reply with only a short plan in this form:

# A short title
One sentence on the approach.

- [ ] One step in under 15 words, naming the file it touches
(3 to 8 steps)

## Questions
- Up to 3 short questions the person must decide, each with its likely answers: Which layout? Options: Grid | List
(leave this section out if there is nothing to decide)`;

/** Put before the person's ask in an Ask turn. */
const ASK_NOTE = "Ask mode: answer the question. Look at the project as you need (read and list files, look at the preview, search the docs), but change nothing. If the answer is a change, say what you would change and where; don't make it.";

/** What goes before an ask in this mode, if anything. */
export const modeNote = (mode: ChatMode) => (mode === "plan" ? PLAN_NOTE : mode === "ask" ? ASK_NOTE : "");

/** `summary`: the line on the approach under the title, when there is one. */
export type Plan = { title: string; summary?: string; steps: string[]; questions: string[] };

const HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const BOLD_LINE = /^\s*\*\*(.+?)\*\*:?\s*$/;
const CHECK = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+(.+?)\s*$/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/;
const QUESTIONS = /^questions?\b/i;

const clean = (s: string) => s.replace(/^\*\*(.+)\*\*$/, "$1").replace(/:$/, "").trim();

/** The plan in an agent's reply: its title, checklist steps and questions. Null when it has no checklist. */
export function parsePlan(text: string): Plan | null {
  let title = "";
  let summary = "";
  const steps: string[] = [];
  const questions: string[] = [];
  let inQuestions = false;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const head = HEADING.exec(line) ?? BOLD_LINE.exec(line);
    if (head) {
      const h = clean(head[1]!);
      if (QUESTIONS.test(h)) inQuestions = true;
      else if (!title && !steps.length) title = h;
      else inQuestions = false;
      continue;
    }
    const check = CHECK.exec(line);
    if (check && !inQuestions) { steps.push(check[1]!); continue; }
    if (inQuestions) {
      const item = ITEM.exec(line);
      questions.push(clean(item ? item[1]! : line));
    } else if (title && !steps.length && !summary && !ITEM.test(line)) summary = line.trim();
  }
  if (!steps.length) return null;
  return { title: title || "Plan", ...(summary ? { summary } : {}), steps, questions };
}

/**
 * The plan card as the person left it: each step's text and check, answers to its questions,
 * and whether it was built, or sent back with a revision request (a newer plan replaces it).
 */
export type PlanCardState = { steps: { text: string; on: boolean }[]; answers?: string[]; built?: boolean; revised?: boolean };

/** The card's state: what was saved with its reply, else every step of the plan, checked. */
export const planCard = (plan: Plan | null, saved?: PlanCardState): PlanCardState =>
  saved?.steps?.length ? saved : { steps: (plan?.steps ?? []).map((text) => ({ text, on: true })) };

/** A question's text and the answers the plan offers for it ("Which layout? Options: Grid | List"). */
export function questionOptions(q: string): { text: string; options: string[] } {
  const m = /^(.*?)\s*[([]?\s*options?\s*:\s*(.+?)\s*[)\]]?\s*$/i.exec(q);
  const options = m ? m[2]!.split("|").map((o) => o.trim()).filter(Boolean) : [];
  return m && m[1]!.trim() && options.length >= 2 ? { text: m[1]!.trim(), options } : { text: q, options: [] };
}

const answeredLines = (questions: string[], answers: string[]) =>
  questions.flatMap((q, i) => (answers[i]?.trim() ? [`- ${questionOptions(q).text} ${answers[i].trim()}`] : []));

/** The steps a build sends: the checked ones that still say something. */
export const keptSteps = (card: PlanCardState) => card.steps.filter((s) => s.on && s.text.trim()).map((s) => s.text);

/** The normal turn that builds the steps the person kept, with their answers to the plan's questions. */
export function buildPrompt(steps: string[], questions: string[] = [], answers: string[] = []) {
  const answered = answeredLines(questions, answers);
  return `Build this plan:\n${steps.map((s) => `- ${s.trim()}`).join("\n")}${answered.length ? `\n\nAnswers to your questions:\n${answered.join("\n")}` : ""}`;
}

/** The plan turn that sends a plan back: the plan as the person left it, and what should change. */
export function revisePrompt(title: string, card: PlanCardState, questions: string[], request: string) {
  const steps = card.steps.filter((s) => s.text.trim()).map((s) => `- ${s.on ? "" : "(skipped) "}${s.text.trim()}`);
  const answered = answeredLines(questions, card.answers ?? []);
  return [
    `Revise this plan, "${title}":\n${steps.join("\n")}`,
    answered.length ? `Answers to your questions:\n${answered.join("\n")}` : "",
    `What should change:\n${request.trim()}`,
  ].filter(Boolean).join("\n\n");
}

/** "/plan <ask>" or "/ask <ask>": the mode and the ask, or null when the text isn't either command. */
export function modeCommand(text: string): { mode: "plan" | "ask"; ask: string } | null {
  const m = /^\/(plan|ask)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? { mode: m[1] as "plan" | "ask", ask: (m[2] ?? "").trim() } : null;
}

/** "/plan <ask>": the ask, or null when the text isn't that command. */
export function planCommand(text: string): string | null {
  const c = modeCommand(text);
  return c?.mode === "plan" ? c.ask : null;
}

/** Tools a plan turn may use: they only look. `run` is allowed for read-only commands. */
const PLAN_TOOLS = new Set([
  "list_files", "read_file", "code_outline", "host_list_files", "host_read_file", "get_window_state", "check_preview", "navigate", "scroll", "move_cursor",
  "web_fetch", "get_web_content", "web_search", "search_docs", "get_selection", "list_comments",
  "diff_since", "db_schema", "query_data", "ask_user", "run", "host_run", "task_status",
]);

/** Commands that only read. Anything else, redirection or command substitution included, is refused. */
const READERS = new Set([
  "ls", "cat", "head", "tail", "wc", "grep", "egrep", "fgrep", "rg", "find", "tree", "pwd", "stat", "file", "du", "df",
  "sort", "uniq", "cut", "tr", "basename", "dirname", "realpath", "readlink", "echo", "printf", "which", "jq", "diff", "true",
]);
const GIT_READS = new Set(["status", "log", "diff", "show", "ls-files", "blame", "branch", "rev-parse"]);

/** Whether a shell command only reads: pipelines and && / || / ; chains of known readers, no redirection. */
export function isReadOnlyCommand(command: string): boolean {
  const c = command.trim();
  if (!c || /[<>`]|\$\(/.test(c)) return false;
  return c.split(/\|\|?|&&|;|\n/).every((part) => {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return false;
    const [cmd, sub] = words;
    if (cmd === "git") return GIT_READS.has(sub ?? "") && !words.includes("--output");
    if (cmd === "find") return !words.some((w) => /^-(delete|exec|execdir|ok|okdir|fprint\w*|fls)$/.test(w));
    if (cmd === "sort") return !words.some((w) => w === "-o" || w.startsWith("--output"));
    return READERS.has(cmd!);
  });
}

/** Why a tool call is refused in a Plan (or Ask) turn, or null when it may run. */
export function planRefusal(name: string, input: unknown, mode: "plan" | "ask" = "plan"): string | null {
  const [label, instead] = mode === "ask" ? ["Ask mode", "Answer instead"] : ["Plan mode", "Reply with the plan instead"];
  if (!PLAN_TOOLS.has(name)) return `${label} is read-only: ${name} isn't available. ${instead}.`;
  if ((name === "run" || name === "host_run") && !isReadOnlyCommand(String((input as { command?: unknown } | null)?.command ?? ""))) {
    return `${label} is read-only: only commands that read (ls, cat, grep, find, git log...) run. ${instead}.`;
  }
  if (name === "run" && (input as { background?: unknown } | null)?.background) return `${label} is read-only: background commands aren't available. ${instead}.`;
  return null;
}

/** A tool that refuses to change anything while `mode()` says a Plan or Ask turn is on. */
// Method syntax on purpose: its parameters compare bivariantly, so a tool with a narrower input type fits.
export function planGuard<T extends { name: string; execute(input: unknown, ctx: unknown): unknown }>(tool: T, mode: () => ChatMode): T {
  return {
    ...tool,
    execute(input: unknown, ctx: unknown) {
      const m = mode();
      const why = m === "build" ? null : planRefusal(tool.name, input, m);
      if (why) throw new Error(why);
      return tool.execute(input, ctx);
    },
  };
}
