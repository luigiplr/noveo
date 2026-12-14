// fx's other in-page commands, beside `browser` (fxBrowser.ts): the chat agent's step checklist
// and integrations, as shell commands its harness answers here (fxHost.ts workspace.exec).
//
//   todos done="Read the page" active="Make the background white" pending="Check it"
//   todos clear
//   integrate resend          asks the person for the key in the chat, installs, prints setup notes
import { toast } from "sonner";
import { addIntegrationTool } from "@/tools/integrations";
import { askUser } from "./factory/ask";
import { getState } from "./factory/store";
import { showChat } from "./agentView";
import { words } from "./fxBrowser";
import { clearTodos, setTodos, type Todo, type TodoStatus } from "./todos";

const COMMANDS = /^\s*(todos|integrate)(\s|$)/;
export const isPageCommand = (command: string) => COMMANDS.test(command);

const STATUSES = new Set<string>(["done", "active", "pending"]);

function todos(args: string[]): { code: number; output: string } {
  if (args[0] === "clear") { clearTodos(); return { code: 0, output: "Cleared." }; }
  const list: Todo[] = [];
  for (const a of args) {
    const at = a.indexOf("=");
    const status = a.slice(0, at);
    if (at < 1 || !STATUSES.has(status)) return { code: 2, output: `todos: "${a}" isn't done=, active= or pending= followed by the step.` };
    const text = a.slice(at + 1).trim().slice(0, 120);
    if (text) list.push({ text, status: status as TodoStatus });
  }
  if (!list.length) return { code: 2, output: 'todos done="…" active="…" pending="…" (the whole list, in order), or todos clear.' };
  setTodos(getState().projectId, list.slice(0, 12));
  return { code: 0, output: `${list.filter((t) => t.status === "done").length} of ${list.length} done.` };
}

/** The chat's question card, with a toast pointing to it: fx's terminal view hides the chat. */
async function askInChat(questions: Parameters<typeof askUser>[0], signal?: AbortSignal) {
  const id = toast("fx needs a key", {
    description: questions.map((q) => q.secret ?? q.question).join(", "),
    duration: Infinity,
    action: { label: "Answer", onClick: showChat },
  });
  try {
    return await askUser(questions, signal);
  } finally {
    toast.dismiss(id);
  }
}

/** Runs a `todos` or `integrate` line: the output and exit code a shell command would give. */
export async function runPageCommand(command: string, signal?: AbortSignal): Promise<{ code: number; output: string }> {
  const w = words(command.trim());
  if (!w) return { code: 2, output: "Run it on its own, without pipes, redirects or other commands." };
  const [name, ...args] = w;
  if (name === "todos") return todos(args);
  const tool = addIntegrationTool(askInChat);
  if (!args[0] || args[0] === "--help") return { code: 0, output: tool.description };
  try {
    return { code: 0, output: String(await tool.execute({ name: args[0] }, { signal })) };
  } catch (e) {
    return { code: 1, output: `integrate: ${e instanceof Error ? e.message : String(e)}` };
  }
}
