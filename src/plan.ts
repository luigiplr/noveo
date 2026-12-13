// Plan mode: a turn that looks at the project and answers with a plan instead of changing it.
// The pieces that need no browser live here, so scripts/plan.test.mjs can test them in Node:
// the turn's note to the agent, the parser for the checklist it answers with, the prompt that
// builds a plan, and the guard that keeps a plan turn read-only. The toggle's state is in
// src/ui/planMode.ts; the card is src/components/factory/chat/PlanCard.tsx.

/** Put before the person's ask in a plan turn (the system prompt stays as it is). */
export const PLAN_NOTE = `Plan mode: inspect the project as you need (read and list files, look at the preview, search the docs), but change nothing. Then reply with only a short plan in this form:

# A title
- [ ] One step, on one line
(3 to 8 steps)

## Questions
- Anything you need the person to decide (leave this out if nothing)`;

export type Plan = { title: string; steps: string[]; questions: string[] };

const HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const BOLD_LINE = /^\s*\*\*(.+?)\*\*:?\s*$/;
const CHECK = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]\s+(.+?)\s*$/;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.+?)\s*$/;
const QUESTIONS = /^questions?\b/i;

const clean = (s: string) => s.replace(/^\*\*(.+)\*\*$/, "$1").replace(/:$/, "").trim();

/** The plan in an agent's reply: its title, checklist steps and questions. Null when it has no checklist. */
export function parsePlan(text: string): Plan | null {
  let title = "";
  const steps: string[] = [];
  const questions: string[] = [];
  let inQuestions = false;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const head = HEADING.exec(line) ?? BOLD_LINE.exec(line);
    if (head) {
      const h = clean(head[1]);
      if (QUESTIONS.test(h)) inQuestions = true;
      else if (!title && !steps.length) title = h;
      else inQuestions = false;
      continue;
    }
    const check = CHECK.exec(line);
    if (check && !inQuestions) { steps.push(check[1]); continue; }
    if (inQuestions) {
      const item = ITEM.exec(line);
      questions.push(clean(item ? item[1] : line));
    }
  }
  if (!steps.length) return null;
  return { title: title || "Plan", steps, questions };
}

/** The plan card as the person left it: each step's text and check, and whether it was built. */
export type PlanCardState = { steps: { text: string; on: boolean }[]; built?: boolean };

/** The card's state: what was saved with its reply, else every step of the plan, checked. */
export const planCard = (plan: Plan | null, saved?: PlanCardState): PlanCardState =>
  saved?.steps?.length ? saved : { steps: (plan?.steps ?? []).map((text) => ({ text, on: true })) };

/** The steps a build sends: the checked ones that still say something. */
export const keptSteps = (card: PlanCardState) => card.steps.filter((s) => s.on && s.text.trim()).map((s) => s.text);

/** The normal turn that builds the steps the person kept. */
export const buildPrompt = (steps: string[]) => `Build this plan:\n${steps.map((s) => `- ${s.trim()}`).join("\n")}`;

/** "/plan <ask>": the ask, or null when the text isn't that command. */
export function planCommand(text: string): string | null {
  const m = /^\/plan(?:\s+([\s\S]*))?$/.exec(text.trim());
  return m ? (m[1] ?? "").trim() : null;
}

/** Tools a plan turn may use: they only look. `run` is allowed for read-only commands. */
export const PLAN_TOOLS = new Set([
  "list_files", "read_file", "get_window_state", "check_preview", "navigate", "scroll", "move_cursor",
  "web_fetch", "get_web_content", "web_search", "search_docs", "get_selection", "list_secrets",
  "diff_since", "db_schema", "ask_user", "run",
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
    return READERS.has(cmd);
  });
}

/** Why a tool call is refused in a plan turn, or null when it may run. */
export function planRefusal(name: string, input: unknown): string | null {
  if (!PLAN_TOOLS.has(name)) return `Plan mode is read-only: ${name} isn't available. Reply with the plan instead.`;
  if (name === "run" && !isReadOnlyCommand(String((input as { command?: unknown } | null)?.command ?? ""))) {
    return "Plan mode is read-only: only commands that read (ls, cat, grep, find, git log...) run. Reply with the plan instead.";
  }
  return null;
}

/** A tool that refuses to run while `planning()` says a plan turn is on. */
export function planGuard<T extends { name: string; execute: (input: any, ctx: any) => unknown }>(tool: T, planning: () => boolean): T {
  return {
    ...tool,
    execute(input: unknown, ctx: unknown) {
      const why = planning() ? planRefusal(tool.name, input) : null;
      if (why) throw new Error(why);
      return tool.execute(input, ctx);
    },
  };
}
