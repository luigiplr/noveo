// A thread in its popover: the note, the replies, a reply box, and what can be done with it
// (resolve or reopen, hand it to the agent, delete your own). And the composer a new pin opens.
import { useRef, useState } from "react";
import ArrowUp from "lucide-react/icons/arrow-up";
import CircleCheck from "lucide-react/icons/circle-check";
import Ellipsis from "lucide-react/icons/ellipsis";
import LoaderCircle from "lucide-react/icons/loader-circle";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import Trash from "lucide-react/icons/trash";
import Unlink from "lucide-react/icons/unlink";
import WandSparkles from "lucide-react/icons/wand-sparkles";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/ui/utils";
import { ago, anchorLabel, canDelete, stateOf, type Anchor, type Author, type Thread } from "@/comments/model";
import { cancelDraft, meId, nameOf, openThread, post, removeReply, removeThreadById, reopenThread, reply, resolveThread } from "@/comments/store";
import { sendToAgent } from "@/comments/agent";
import { AuthorAvatar, useNow } from "./bits";

/** Enter sends, Shift+Enter is a new line. */
function Box({ placeholder, onSend, autoFocus, onCancel, big }: { placeholder: string; onSend: (text: string) => void; autoFocus?: boolean; onCancel?: () => void; big?: boolean }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const send = () => {
    if (!text.trim()) return;
    onSend(text);
    setText("");
    ref.current?.focus();
  };
  return (
    <div className="flex items-end gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
      <textarea
        ref={ref}
        value={text}
        autoFocus={autoFocus}
        rows={1}
        maxLength={4000}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
          else if (e.key === "Escape" && onCancel) { e.preventDefault(); onCancel(); }
        }}
        className={cn("field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-1 text-ui leading-5 outline-none placeholder:text-muted-foreground", big ? "min-h-14" : "min-h-7")}
      />
      <Button size="icon-xs" className="mb-0.5 rounded-full" disabled={!text.trim()} onClick={send} aria-label={big ? "Post" : "Reply"}>
        <ArrowUp className="size-3.5" strokeWidth={2.25} />
      </Button>
    </div>
  );
}

function Message({ author, text, at, now, onDelete }: { author: Author; text: string; at: number; now: number; onDelete?: () => void }) {
  return (
    <div className="group flex gap-2.5 px-3 py-2">
      <AuthorAvatar author={author} />
      <div className="min-w-0 flex-1">
        <div className="flex h-[22px] items-center gap-1.5 text-xs">
          <span className="truncate font-medium">{nameOf(author.id, author.name)}</span>
          <span className="shrink-0 text-muted-foreground" title={new Date(at).toLocaleString()}>{ago(at, now)}</span>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label="Delete reply"
              className="ml-auto grid size-5 place-items-center rounded text-muted-foreground opacity-0 transition-opacity outline-none group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <Trash className="size-3" />
            </button>
          )}
        </div>
        <p className="text-ui leading-5 break-words whitespace-pre-wrap">{text}</p>
      </div>
    </div>
  );
}

async function handOff(ids: string[]) {
  const why = await sendToAgent(ids);
  if (why) toast.error(why);
}

/** An open thread. */
export function ThreadCard({ thread, detached }: { thread: Thread; detached: boolean }) {
  const now = useNow();
  const st = stateOf(thread);
  const mine = canDelete(thread, meId());
  const resolved = thread.status === "resolved";
  return (
    <div className="flex max-h-[min(32rem,70vh)] flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground" title={anchorLabel(thread.anchor)}>{anchorLabel(thread.anchor)}</span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className={cn("size-7", resolved ? "text-ok" : "text-muted-foreground hover:text-foreground")}
              onClick={() => (resolved ? reopenThread(thread.id) : resolveThread(thread.id))}
              aria-label={resolved ? "Reopen" : "Resolve"}
            >
              {resolved ? <RotateCcw className="size-3.5" /> : <CircleCheck className="size-4" strokeWidth={1.75} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{resolved ? "Reopen" : "Resolve"}</TooltipContent>
        </Tooltip>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" className="size-7 text-muted-foreground hover:text-foreground" aria-label="More">
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {!resolved && st !== "working" && <DropdownMenuItem onSelect={() => void handOff([thread.id])}><WandSparkles />Send to agent</DropdownMenuItem>}
            {resolved ? <DropdownMenuItem onSelect={() => reopenThread(thread.id)}><RotateCcw />Reopen</DropdownMenuItem> : <DropdownMenuItem onSelect={() => resolveThread(thread.id)}><CircleCheck />Resolve</DropdownMenuItem>}
            {mine && <DropdownMenuItem variant="destructive" onSelect={() => { removeThreadById(thread.id); openThread(null); }}><Trash />Delete</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {(st === "working" || st === "addressed" || (detached && !resolved)) && (
        <div className={cn("flex min-h-9 shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs", st === "working" ? "text-agent" : st === "addressed" ? "text-ok" : "text-muted-foreground")}>
          {st === "working" && <><LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />The agent is on it</>}
          {st === "addressed" && (
            <>
              <CircleCheck className="size-3.5" />
              <span className="flex-1">The agent made a change</span>
              <Button size="xs" variant="outline" onClick={() => resolveThread(thread.id)}>Resolve</Button>
            </>
          )}
          {st === "open" && detached && <><Unlink className="size-3.5" />Its element is gone from the page</>}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        <Message author={thread.author} text={thread.text} at={thread.at} now={now} />
        {thread.replies.map((r) => (
          <Message key={r.id} author={r.author} text={r.text} at={r.at} now={now} onDelete={canDelete(r, meId()) ? () => removeReply(thread.id, r.id) : undefined} />
        ))}
      </div>

      <div className="shrink-0 space-y-2 border-t p-2.5">
        <Box placeholder="Reply" onSend={(t) => reply(thread.id, t)} onCancel={() => openThread(null)} />
        {!resolved && st !== "working" && (
          <Button variant="secondary" size="sm" className="h-8 w-full text-xs" onClick={() => void handOff([thread.id])}>
            <WandSparkles className="size-3.5" />Send to agent
          </Button>
        )}
      </div>
    </div>
  );
}

/** A new pin's first note. */
export function DraftCard({ anchor, onPosted }: { anchor: Anchor; onPosted: (id: string) => void }) {
  return (
    <div className="space-y-2 p-2.5">
      <div className="truncate px-0.5 font-mono text-2xs text-muted-foreground" title={anchorLabel(anchor)}>{anchorLabel(anchor)}</div>
      <Box big autoFocus placeholder="Add a comment" onCancel={cancelDraft} onSend={(t) => { const id = post(t); if (id) onPosted(id); }} />
    </div>
  );
}
