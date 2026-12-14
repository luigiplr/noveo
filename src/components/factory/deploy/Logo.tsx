import { targetOf } from "@/deploy/targets";
import type { ProviderId } from "@/deploy/types";
import { cn } from "@/ui/utils";

/** A provider's mark in currentColor (simple-icons paths; see src/deploy/logos.ts). */
export function Logo({ provider, className }: { provider: ProviderId; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 fill-current", className)}>
      <path d={targetOf(provider).logo} fillRule={targetOf(provider).logoEvenOdd ? "evenodd" : undefined} />
    </svg>
  );
}
