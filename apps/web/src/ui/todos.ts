// The agent's checklist for the task at hand (update_todos, src/tools/todos.ts), shown above the
// chat box (TodoCard). Kept in memory for the open project: a new chat, another project or a
// reload starts without one.
import { useSyncExternalStore } from "react";

export type TodoStatus = "pending" | "active" | "done";
export type Todo = { text: string; status: TodoStatus };

let current: { project: string | null; todos: Todo[] } = { project: null, todos: [] };
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function setTodos(project: string | null, todos: Todo[]) {
  current = { project, todos };
  emit();
}
export function clearTodos() {
  if (!current.todos.length) return;
  current = { project: null, todos: [] };
  emit();
}

const subscribe = (l: () => void) => (listeners.add(l), () => { listeners.delete(l); });
/** The open project's checklist (empty when it belongs to another project). */
export function useTodos(project: string | null): Todo[] {
  const s = useSyncExternalStore(subscribe, () => current);
  return s.project === project ? s.todos : EMPTY;
}
const EMPTY: Todo[] = [];
