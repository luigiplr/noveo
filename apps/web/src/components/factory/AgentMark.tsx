// The mark of an agent driving this tab from outside (src/outsideAgents), monochrome like the
// app's other marks (ProviderIcon.tsx), picked from the name its client gave; a dot for any other.
import { siClaude, siCursor } from "simple-icons";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/ui/utils";
import { MARKS } from "./providerMarks";

export function AgentMark({ caller, className }: { caller: string; className?: string }) {
  const name = caller.toLowerCase();
  const d = name.includes("claude") ? siClaude.path : name.includes("cursor") ? siCursor.path : /codex|chatgpt|openai/.test(name) ? MARKS.openai : null;
  if (!d) return <StatusDot tone="agent" pulse />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-3.5 shrink-0 text-foreground", className)}>
      <path d={d} fill="currentColor" />
    </svg>
  );
}
