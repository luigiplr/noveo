// The agent's checklist for the task at hand (update_todos), above the chat box: what's done,
// what it's on, what's left. Gone once a finished turn has every item done.
import { useId, useState } from "react";
import { useAuiState } from "@assistant-ui/react";
import { Check, ChevronRight, Circle, ListChecks } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useFactory } from "@/ui/factory";
import { useTodos } from "@/ui/todos";
import { cn } from "@/ui/utils";

export function TodoCard() {
  const project = useFactory((s) => s.projectId);
  const todos = useTodos(project);
  const running = useAuiState((s) => s.thread.isRunning);
  const [open, setOpen] = useState(true);
  const listId = useId();
  const done = todos.filter((t) => t.status === "done").length;
  if (!todos.length || (!running && done === todos.length)) return null;
  const active = todos.find((t) => t.status === "active");
  return (
    <div className="mb-2 rounded-xl border bg-surface px-3 py-2 text-ui animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={listId}
        className="flex w-full items-center gap-2 rounded-md text-left text-xs text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <ListChecks className="size-3.5 shrink-0" aria-hidden />
        <span className="shrink-0 font-medium text-foreground/85">{done} of {todos.length} done</span>
        {!open && active && <span className="min-w-0 flex-1 truncate">{active.text}</span>}
        <ChevronRight className={cn("ml-auto size-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        // Past about eight rows the list scrolls, so the chat box stays where it is.
        <ul id={listId} className="mt-1.5 flex max-h-52 flex-col gap-1 overflow-y-auto" aria-label="The agent's steps">
          {todos.map((t, i) => (
            <li key={i} className="flex items-start gap-2 text-ui">
              <span className="mt-[0.1875rem] flex size-3.5 shrink-0 items-center justify-center">
                {t.status === "done" ? <Check className="size-3.5 text-ok" aria-label="done" /> : t.status === "active" && running ? <Spinner className="size-3" /> : <Circle className="size-3 text-muted-foreground/60" aria-label="to do" />}
              </span>
              <span className={cn("min-w-0 flex-1", t.status === "done" ? "text-muted-foreground line-through decoration-muted-foreground/40" : t.status === "active" ? "font-medium text-foreground" : "text-foreground/75")}>{t.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
