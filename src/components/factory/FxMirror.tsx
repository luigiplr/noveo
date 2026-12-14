// What the fx tab shows while a Chat turn runs. libfx's terminal takes no events from the page,
// only a saved session when it starts (src/ui/fxSync.ts), and resuming it on an unfinished turn
// could run that turn twice. So the turn so far is drawn here, in the terminal's own type and
// colours, from the Chat's transcript; when the turn ends, fx restarts on the whole
// conversation underneath and this fades out once fx is ready (FxTerminalPane).
import { useEffect, useMemo, useRef } from "react";
import { useFactory, type ChatItem } from "@/ui/factory";
import { cn } from "@/ui/utils";

export function FxMirror({ shown }: { shown: boolean }) {
  const chat = useFactory((s) => s.chat);
  const busy = useFactory((s) => s.busy);
  const activity = useFactory((s) => s.activity);
  // This turn: the last thing asked, and everything after it.
  const turn = useMemo(() => chat.slice(Math.max(0, chat.findLastIndex((c) => c.kind === "user"))), [chat]);

  // Stay at the bottom as the turn grows, unless the reader scrolled up.
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = turn.at(-1);
  const size = turn.length + (last && "text" in last ? last.text.length : 0);
  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [size]);

  return (
    <div
      aria-hidden={!shown}
      className={cn("absolute inset-0 z-10 flex flex-col bg-term font-mono text-xs leading-[1.6] transition-opacity duration-200", shown ? "opacity-100" : "pointer-events-none opacity-0")}
    >
      <div
        ref={box}
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
        className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4"
      >
        {turn.map((c) => <Line key={c.id} item={c} />)}
      </div>
      <div className="flex h-8 shrink-0 items-center gap-2 border-t px-4 text-2xs text-muted-foreground">
        <span className={cn("size-1.5 rounded-full", busy ? "bg-agent motion-safe:animate-pulse" : "bg-ok")} />
        <span className="min-w-0 truncate">{busy ? `Working in Chat${activity ? ` · ${activity}` : ""}` : "Opening in fx"}</span>
      </div>
    </div>
  );
}

function Line({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case "user":
      return (
        <div className="mb-3 flex gap-2 rounded-sm bg-muted/60 px-2 py-1 text-foreground">
          <span className="text-agent">›</span>
          <span className="min-w-0 whitespace-pre-wrap break-words">{item.text}</span>
        </div>
      );
    case "agent":
      return <div className="mb-2 whitespace-pre-wrap break-words text-foreground">{item.text}</div>;
    case "tool":
      return (
        <div className="flex min-w-0 gap-2 text-muted-foreground">
          <span className={cn("shrink-0", item.state === "run" ? "text-agent motion-safe:animate-pulse" : item.state === "error" ? "text-destructive" : "text-ok")}>
            {item.state === "run" ? "●" : item.state === "error" ? "✗" : "✓"}
          </span>
          <span className="shrink-0 text-foreground/80">{item.name}</span>
          {item.arg && <span className="min-w-0 truncate">{item.arg}</span>}
        </div>
      );
    case "thought":
      return null;
    case "meta":
      return <div className={cn("my-1", item.tone === "error" ? "text-destructive" : "text-muted-foreground/80")}>{item.text}</div>;
  }
}
