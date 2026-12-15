// The model's reasoning in the chat: open and following along while it thinks, then folded
// to "Thought for 12 s", which opens again on a click.
import { useEffect, useRef, useState } from "react";
import { useAuiState } from "@assistant-ui/react";
import Brain from "lucide-react/icons/brain";
import ChevronRight from "lucide-react/icons/chevron-right";
import { cn } from "@/ui/utils";
import { useSeconds } from "../useElapsed";
import { MarkdownText } from "./Markdown";

export function Thought() {
  const startedAt = useAuiState((s) => (s.part.type === "reasoning" ? (s.part.timing?.startedAt ?? null) : null));
  const endedAt = useAuiState((s) => (s.part.type === "reasoning" ? (s.part.timing?.completedAt ?? null) : null));
  const running = useAuiState((s) => s.part.status?.type === "running") && endedAt === null;
  const text = useAuiState((s) => (s.part.type === "reasoning" ? s.part.text : ""));
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? running;
  const secs = useSeconds(running ? startedAt : null);
  const took = startedAt !== null && endedAt !== null ? Math.max(1, Math.round((endedAt - startedAt) / 1000)) : null;
  const label = running ? "Thinking" : took ? `Thought for ${took} s` : "Thought";

  // While it streams, the box keeps its newest line in view, unless the person scrolled up in it:
  // then it stays put, and scrolling on past its top moves the chat, as a reader expects.
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (running && el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [running, text]);

  if (!text.trim()) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setPicked(!open)}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <Brain className="size-3.5 shrink-0 opacity-70" />
        <span className={cn("shrink-0", running && "text-shimmer")}>{label}</span>
        {running && secs >= 5 && <span className="shrink-0 text-muted-foreground/70 tabular-nums">{Math.floor(secs)} s</span>}
        <ChevronRight className={cn("size-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div ref={box} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4; }} className={cn("chat-thought mt-0.5 mb-1 ml-[0.85rem] border-l pl-3", running && "max-h-48 overflow-y-auto")}>
          <MarkdownText />
        </div>
      )}
    </div>
  );
}
