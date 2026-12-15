// Messages waiting for the turn to end, above the composer: each can be sent now (joining the
// running turn, queue.ts), taken back to edit, or removed.
import { createContext, useContext } from "react";
import { ComposerPrimitive, QueueItemPrimitive, useAuiState } from "@assistant-ui/react";
import { ArrowUp, CornerDownRight, Paperclip, Pencil, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

/** Puts a queued message back in the composer (ChatPane binds it to the thread's composer). */
export const EditQueued = createContext<(id: string) => void>(() => {});

export function QueuedMessages() {
  const count = useAuiState((s) => s.composer.queue.length);
  if (!count) return null;
  return (
    <ul className="mb-2 flex flex-col gap-1" aria-label="Queued messages">
      <ComposerPrimitive.Queue>{() => <QueuedMessage />}</ComposerPrimitive.Queue>
    </ul>
  );
}

function QueuedMessage() {
  const id = useAuiState((s) => s.queueItem.id);
  const attached = useAuiState((s) => s.queueItem.parts.some((p) => p.type === "file"));
  const textOnly = useAuiState((s) => s.queueItem.parts.every((p) => p.type === "text"));
  const edit = useContext(EditQueued);
  return (
    <li className="group flex items-center gap-2 rounded-xl border bg-surface py-1.5 pr-1.5 pl-3 text-ui animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none">
      <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <QueueItemPrimitive.Text className="min-w-0 flex-1 truncate text-foreground/90" />
      {attached && <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="With attachments" />}
      {/* An image can't join a running turn, so a message with one waits for the next. */}
      {textOnly && (
        <Tooltip>
          <TooltipTrigger asChild>
            <QueueItemPrimitive.Steer asChild>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Send now" className="size-5.5 text-muted-foreground hover:text-foreground">
                <ArrowUp className="size-3.5" />
              </Button>
            </QueueItemPrimitive.Steer>
          </TooltipTrigger>
          <TooltipContent>Send now</TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => edit(id)} aria-label="Edit" className="size-5.5 text-muted-foreground hover:text-foreground">
            <Pencil className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Edit</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <QueueItemPrimitive.Remove aria-label="Remove" className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none">
            <X className="size-3.5" />
          </QueueItemPrimitive.Remove>
        </TooltipTrigger>
        <TooltipContent>Remove</TooltipContent>
      </Tooltip>
    </li>
  );
}
