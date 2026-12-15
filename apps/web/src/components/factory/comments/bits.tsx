// Small pieces the comments views share: an author's avatar, a pin's bubble, the state chip,
// and a clock that ticks the "5m" times along.
import { useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import LoaderCircle from "lucide-react/icons/loader-circle";
import { cn } from "@/ui/utils";
import type { Author, Thread } from "@/comments/model";
import { AGENT, stateOf } from "@/comments/model";
import { meId, nameOf } from "@/comments/store";

/** Your own initial on the neutral colour, or theirs in their session colour. */
export function AuthorAvatar({ author, size = 22 }: { author: Author; size?: number }) {
  const name = nameOf(author.id, author.name);
  const agent = author.id === AGENT.id;
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold", agent ? "bg-agent text-white" : author.color ? "text-black/80" : "bg-foreground text-background")}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.45), ...(author.color ? { background: author.color } : {}) }}
    >
      {(author.id === meId() && !author.color ? "Y" : name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

/** A pin's bubble: its number, tipped at the bottom left like a speech bubble. */
export function PinBubble({ thread, n, quiet, active, className }: { thread: Thread; n: number; quiet?: boolean; active?: boolean; className?: string }) {
  const st = stateOf(thread);
  const color = thread.author.color;
  const agent = thread.author.id === AGENT.id;
  return (
    <span
      className={cn(
        "relative grid size-7 place-items-center rounded-full rounded-bl-[5px] border-2 border-background text-2xs font-semibold tabular-nums shadow-[0_2px_8px_rgb(10_20_50/.28)] transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none",
        agent ? "bg-agent text-white" : color ? "text-black/80" : "bg-foreground text-background",
        st === "resolved" && "opacity-60",
        quiet && "scale-[.72] opacity-70",
        active && "scale-110",
        className,
      )}
      style={{ transformOrigin: "bottom left", ...(color ? { background: color } : {}) }}
    >
      {n}
      {st === "working" && (
        <span className="absolute -top-1.5 -right-1.5 grid size-3.5 place-items-center rounded-full bg-background">
          <LoaderCircle className="size-3 animate-spin text-agent motion-reduce:animate-none" strokeWidth={2.5} />
        </span>
      )}
      {st === "addressed" && (
        <span className="absolute -top-1.5 -right-1.5 grid size-3.5 place-items-center rounded-full bg-ok text-background">
          <Check className="size-2.5" strokeWidth={3} />
        </span>
      )}
    </span>
  );
}

/** The thread's state in a word, when it isn't plain open. */
export function StateChip({ thread, detached }: { thread: Thread; detached?: boolean }) {
  const st = stateOf(thread);
  const chip = (text: string, cls: string) => <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-1.5 text-2xs font-medium", cls)}>{text}</span>;
  if (st === "working") return chip("Working", "bg-agent-soft text-agent");
  if (st === "addressed") return chip("Addressed", "bg-ok/12 text-ok");
  if (st === "resolved") return chip("Resolved", "bg-muted text-muted-foreground");
  if (detached) return chip("Detached", "bg-warn/12 text-warn");
  return null;
}

/** Re-renders every 30 s, so "now" becomes "1m". */
export function useNow(on = true): number {
  const [now, setNow] = useState(() => Date.now());
  // Turned on again, it starts from the current time.
  const [wasOn, setWasOn] = useState(on);
  if (on !== wasOn) { setWasOn(on); if (on) setNow(() => Date.now()); }
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}
