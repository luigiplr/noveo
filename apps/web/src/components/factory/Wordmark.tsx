import { cn } from "@/ui/utils";

/** "noveo" in lowercase. Its headers draw the mark (Mark.tsx) beside it. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline", className)} aria-label="Noveo" role="img">
      <span aria-hidden>noveo</span>
    </span>
  );
}
