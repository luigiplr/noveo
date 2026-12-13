// The preview toolbar's comments: comment mode's toggle (C), and the list of the project's
// threads (open, resolved or all; this page or every page), where a thread can be jumped to and
// a page's open ones handed to the agent at once.
import { useState } from "react";
import { MessageSquarePlus, MessagesSquare, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { show, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ago, filterThreads, fixable, numbers, type Filter, type Thread } from "@/comments/model";
import { nameOf, openThread, setMode, toggleMode, useComments } from "@/comments/store";
import { sendToAgent } from "@/comments/agent";
import { usePlacement } from "@/comments/placement";
import { PinBubble, StateChip, useNow } from "./bits";

export function CommentsButtons() {
  const mode = useComments((s) => s.mode);
  const ready = useFactory((s) => s.linuxReady && s.frame.loaded && s.viewing === null);
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            disabled={!ready}
            className={mode ? "size-7 bg-accent text-foreground" : "size-7 text-muted-foreground hover:text-foreground"}
            onClick={toggleMode}
            aria-label="Comment"
            aria-pressed={mode}
            aria-keyshortcuts="C"
          >
            <MessageSquarePlus className="size-3.5" strokeWidth={1.75} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{mode ? "Stop commenting" : "Comment"} <kbd className="ml-1 font-sans opacity-60">C</kbd></TooltipContent>
      </Tooltip>
      <CommentsListButton />
    </>
  );
}

function CommentsListButton() {
  const [open, setOpen] = useState(false);
  const count = useComments((s) => s.threads.filter((t) => t.status === "open").length);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className={cn("relative size-7", open ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")} aria-label="Comments">
              <MessagesSquare className="size-3.5" strokeWidth={1.75} />
              {count > 0 && (
                <span className="absolute top-0.5 right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-foreground px-[3px] text-[9.5px] leading-none font-semibold text-background tabular-nums">
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Comments</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        {open && <CommentsList onJump={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  );
}

/** Opens a thread on its page: the preview goes to its route first when it is elsewhere. */
async function jump(t: Thread, here: string | null) {
  if (t.anchor.route !== here) await show(t.anchor.route);
  setMode(true);
  openThread(t.id);
}

function CommentsList({ onJump }: { onJump: () => void }) {
  const threads = useComments((s) => s.threads);
  const factoryRoute = useFactory((s) => s.route);
  const { route: seen, detached } = usePlacement();
  const here = seen ?? factoryRoute;
  const [status, setStatus] = useState<Filter["status"]>("open");
  const [thisPage, setThisPage] = useState(false);
  const now = useNow();
  const list = filterThreads(threads, { status, route: thisPage ? here : null });
  const n = numbers(threads);
  const fix = fixable(threads, here);
  const empty = status === "resolved" ? "No resolved comments" : status === "open" ? "No open comments" : "No comments yet";

  return (
    <div className="flex max-h-[min(30rem,70vh)] flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2.5">
        <ToggleGroup type="single" size="sm" variant="outline" value={status} onValueChange={(v) => v && setStatus(v as Filter["status"])} aria-label="Show">
          <ToggleGroupItem value="open" className="h-7 px-2.5 text-[12px]">Open</ToggleGroupItem>
          <ToggleGroupItem value="resolved" className="h-7 px-2.5 text-[12px]">Resolved</ToggleGroupItem>
          <ToggleGroupItem value="all" className="h-7 px-2.5 text-[12px]">All</ToggleGroupItem>
        </ToggleGroup>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-[12px] text-muted-foreground select-none">
          This page
          <Switch checked={thisPage} onCheckedChange={setThisPage} aria-label="This page only" />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {list.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="text-[13px] font-medium">{empty}</p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">Press C on the preview, then click a spot.</p>
          </div>
        ) : list.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { onJump(); void jump(t, here); }}
            className="flex w-full gap-2.5 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60"
          >
            <PinBubble thread={t} n={n.get(t.id) ?? 0} className="mt-0.5 size-6 shrink-0 text-[10.5px] shadow-none" />
            <span className="min-w-0 flex-1">
              <span className="flex h-5 items-center gap-1.5 text-[12.5px]">
                <span className="truncate font-medium">{nameOf(t.author.id, t.author.name)}</span>
                <span className="shrink-0 text-muted-foreground">{ago(t.at, now)}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1"><StateChip thread={t} detached={t.anchor.route === here && detached.has(t.id)} /></span>
              </span>
              <span className="line-clamp-2 text-[13px] leading-5 break-words">{t.text}</span>
              <span className="mt-0.5 flex gap-2 text-[11.5px] text-muted-foreground">
                {!thisPage && <span className="truncate font-mono">{t.anchor.route}</span>}
                {t.replies.length > 0 && <span className="shrink-0">{t.replies.length === 1 ? "1 reply" : `${t.replies.length} replies`}</span>}
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2.5">
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">{fix.length ? `${fix.length} open on ${here}` : `Nothing open on ${here}`}</span>
        <Button
          size="sm"
          variant="secondary"
          className="h-7 text-[12px]"
          disabled={!fix.length}
          onClick={() => { onJump(); void sendToAgent(fix.map((t) => t.id)).then((why) => { if (why) toast.error(why); }); }}
        >
          <WandSparkles className="size-3.5" />Fix all open
        </Button>
      </div>
    </div>
  );
}
