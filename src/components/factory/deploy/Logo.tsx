import { targetOf } from "@/deploy/targets";
import type { ProviderId } from "@/deploy/types";
import { cn } from "@/ui/utils";

/** A provider's mark in currentColor (simple-icons paths; see src/deploy/logos.ts). A package's target, which has none, shows its initial. */
export function Logo({ provider, className }: { provider: ProviderId; className?: string }) {
  const t = targetOf(provider);
  if (!t.logo) {
    return (
      <span aria-hidden className={cn("grid size-4 place-items-center rounded-sm border border-current/40 text-2xs leading-none font-semibold", className)}>
        {t.label.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 fill-current", className)}>
      <path d={t.logo} fillRule={t.logoEvenOdd ? "evenodd" : undefined} />
    </svg>
  );
}
