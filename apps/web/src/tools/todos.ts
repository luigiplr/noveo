// update_todos: the agent's checklist for a longer task, shown to the person above the chat box
// (src/ui/todos.ts, TodoCard). The whole list each time, so there is nothing to keep in sync.
import { getState } from "@/ui/factory/store";
import { setTodos, type Todo, type TodoStatus } from "@/ui/todos";
import type { HostTool } from "./types";

const STATUSES = new Set<TodoStatus>(["pending", "active", "done"]);

export const updateTodosTool: HostTool = {
  name: "update_todos",
  description:
    "A short checklist for a task with three or more steps, shown to the user above the chat box. Send the whole list each time: exactly one item active while work remains, and done only when that step is fully finished. Update it as each step starts and finishes; don't batch completions. Leave a blocked step active rather than marking it done. Skip it for small tasks.",
  idempotent: true,
  writes: false,
  inputSchema: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          properties: { text: { type: "string", description: "A few words." }, status: { type: "string", enum: ["pending", "active", "done"] } },
          required: ["text", "status"],
        },
      },
    },
    required: ["todos"],
  },
  async execute(input) {
    const raw = (input as { todos?: unknown }).todos;
    if (!Array.isArray(raw)) throw new Error("todos must be a list");
    const todos: Todo[] = raw.slice(0, 12).map((t: { text?: unknown; status?: unknown }) => ({
      text: String(t?.text ?? "").trim().slice(0, 120),
      status: STATUSES.has(t?.status as TodoStatus) ? (t.status as TodoStatus) : "pending",
    })).filter((t) => t.text);
    setTodos(getState().projectId, todos);
    const done = todos.filter((t) => t.status === "done").length;
    return `${done} of ${todos.length} done.`;
  },
};
