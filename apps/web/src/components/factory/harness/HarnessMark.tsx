// A harness's mark: fx's glyph, the provider's for a CLI that works with one, else a terminal.
import { SquareTerminal } from "lucide-react";
import { cn } from "@/ui/utils";
import { CLIS, type HarnessId } from "@/harness/catalog";
import { FxLogo } from "../FxLogo";
import { ProviderIcon } from "../ProviderIcon";

export function HarnessMark({ id, size = "md", className }: { id: HarnessId; size?: "sm" | "md"; className?: string }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-md bg-muted text-foreground", size === "sm" ? "size-4 rounded-sm" : "size-7", className)}>
      {id === "fx"
        ? <FxLogo className={size === "sm" ? "h-2" : "h-3"} />
        : CLIS[id].provider
          ? <ProviderIcon id={CLIS[id].provider} className={size === "sm" ? "size-2.5" : "size-3.5"} />
          : <SquareTerminal className={size === "sm" ? "size-2.5" : "size-3.5"} strokeWidth={1.75} />}
    </span>
  );
}
