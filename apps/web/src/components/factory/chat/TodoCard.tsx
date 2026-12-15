// The agent's checklist for the task at hand (update_todos in the chat, `todos` in fx), above the
// chat box and above fx's terminal: what's done, what it's on, what's left. A long list folds its
// finished steps into one row and scrolls past about eight rows, keeping the current step in
// view. Gone once a finished turn has every item done.
import { useEffect, useId, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import Circle from "lucide-react/icons/circle";
import ListChecks from "lucide-react/icons/list-checks";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { useFactory } from "@/ui/factory";
import { todoRows, useTodos } from "@/ui/todos";
import { cn } from "@/ui/utils";

export function TodoCard({ running, className }: { running: boolean; className?: string }) {
  const project = useFactory((s) => s.projectId);
  const todos = useTodos(project);
  const [open, setOpen] = useState(true);
  const [showDone, setShowDone] = useState(false);
  const listId = useId();
  const activeRow = useRef<HTMLLIElement>(null);
  const done = todos.filter((t) => t.status === "done").length;
  const activeAt = todos.findIndex((t) => t.status === "active");
  const active = todos[activeAt];
  // The step it's on stays in view as the list moves on. Only the list scrolls: scrollIntoView
  // would move every scrollable ancestor too, the chat's thread included, and pull a person
  // reading back through the transcript down to the composer.
  useEffect(() => {
    const row = activeRow.current;
    const box = row?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
    if (!row || !box) return;
    const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop += r.top - b.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }, [activeAt, open]);
  if (!todos.length || (!running && done === todos.length)) return null;
  const { folded, rows } = todoRows(todos, showDone);
  return (
    <div className={cn("mb-2 rounded-xl border bg-surface px-3 py-2 text-ui animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none", className)}>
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
        <ScrollArea className="mt-1.5 [&>[data-slot=scroll-area-viewport]]:max-h-52">
          <ul id={listId} className="flex flex-col gap-1 pr-2" aria-label="The agent's steps">
            {folded > 0 && (
              <li>
                <button
                  type="button"
                  onClick={() => setShowDone(true)}
                  className="flex w-full items-center gap-2 rounded-md text-left text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  <span className="flex size-3.5 shrink-0 items-center justify-center"><Check className="size-3.5 text-ok" aria-hidden /></span>
                  <span>{done} done</span>
                </button>
              </li>
            )}
            {rows.map((t) => (
              <li key={t.i} ref={t.i === activeAt ? activeRow : undefined} className="flex items-start gap-2">
                <span className="mt-[0.1875rem] flex size-3.5 shrink-0 items-center justify-center">
                  {t.status === "done" ? <Check className="size-3.5 text-ok" aria-label="done" /> : t.status === "active" && running ? <Spinner className="size-3" /> : <Circle className="size-3 text-muted-foreground/60" aria-label="to do" />}
                </span>
                <span className={cn("min-w-0 flex-1", t.status === "done" ? "text-muted-foreground line-through decoration-muted-foreground/40" : t.status === "active" ? "font-medium text-foreground" : "text-foreground/75")}>{t.text}</span>
              </li>
            ))}
          </ul>
        </ScrollArea>
      )}
    </div>
  );
}
