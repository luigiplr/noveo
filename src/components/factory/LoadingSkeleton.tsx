// Quiet placeholders while a pane's code or its saved conversation loads. They wait ~150 ms
// before showing, so a fast load never flashes them.
import { useEffect, useState } from "react";
import { cn } from "@/ui/utils";

function useAfter(ms: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

/** The Chat while it loads: a few message-shaped bars and the composer's outline. */
export function ChatSkeleton() {
  const on = useAfter(150);
  return (
    <div className={cn("flex h-full flex-col transition-opacity duration-200", on ? "opacity-100" : "opacity-0")} aria-busy="true" aria-label="Loading the chat">
      <div className="mx-auto flex w-full max-w-[44rem] flex-1 flex-col justify-end gap-6 px-5 pb-4">
        <div className="shimmer ml-auto h-10 w-3/5 rounded-2xl" />
        <div className="space-y-2.5">
          <div className="shimmer h-3 w-11/12 rounded" />
          <div className="shimmer h-3 w-4/5 rounded" />
          <div className="shimmer h-3 w-2/3 rounded" />
        </div>
        <div className="shimmer ml-auto h-10 w-2/5 rounded-2xl" />
      </div>
      <div className="mx-auto w-full max-w-[44rem] px-3 pb-3">
        <div className="h-[5.25rem] rounded-2xl border bg-background" />
      </div>
    </div>
  );
}

/** The fx terminal while its code loads: a few dim lines where fx's banner and prompt go. */
export function TerminalSkeleton() {
  const on = useAfter(150);
  return (
    <div className={cn("h-full space-y-3 bg-term px-3 pt-3 transition-opacity duration-200", on ? "opacity-100" : "opacity-0")} aria-busy="true" aria-label="Loading fx">
      <div className="shimmer h-3 w-56 rounded" />
      <div className="shimmer h-3 w-4 rounded" />
    </div>
  );
}
