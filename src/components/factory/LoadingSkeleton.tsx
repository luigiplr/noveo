// Quiet placeholders while a pane's code or its saved conversation loads. They wait ~150 ms
// before showing, so a fast load never flashes them.
import { useEffect, useState } from "react";
import { cn } from "@/ui/utils";
import { ChatScene } from "./chat/ChatScene";
import { Skeleton } from "@/components/ui/skeleton";

function useAfter(ms: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

/**
 * The Chat while it loads: faint points where its messages will be, and the composer's
 * outline. `leaving`: the conversation is here, so it fades out as the messages fade in.
 */
export function ChatSkeleton({ leaving = false }: { leaving?: boolean }) {
  const on = useAfter(150);
  return (
    <div
      className={cn("relative flex h-full flex-col transition-opacity duration-[250ms] ease-out motion-reduce:transition-none", on && !leaving ? "opacity-100" : "opacity-0")}
      aria-busy={!leaving}
      aria-label="Loading the chat"
    >
      <ChatScene mode="restore" delay={150} leaving={leaving} className="inset-x-0 top-0 bottom-0" />
      <div className="mt-auto mx-auto w-full max-w-[44rem] px-3 pb-3">
        <div className="h-[5.25rem] rounded-2xl border bg-background/80" />
      </div>
    </div>
  );
}

/** The fx terminal while its code loads: a few dim lines where fx's banner and prompt go. */
export function TerminalSkeleton() {
  const on = useAfter(150);
  return (
    <div className={cn("h-full space-y-3 bg-term px-3 pt-3 transition-opacity duration-200", on ? "opacity-100" : "opacity-0")} aria-busy="true" aria-label="Loading fx">
      <Skeleton className="h-3 w-56 rounded" />
      <Skeleton className="h-3 w-4 rounded" />
    </div>
  );
}
