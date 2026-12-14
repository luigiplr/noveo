// A harness's mark: fx's glyph, and each CLI's own logo from simple-icons (CC0 1.0; the marks
// are their owners' trademarks): Claude Code, OpenCode and pi. Codex uses OpenAI's mark
// (providerMarks.ts), which simple-icons no longer carries. Logos keep their brand colour but
// show in greyscale until the row they're in (a `group`) is hovered or picked.
import { siClaudecode, siOpencode, siPi } from "simple-icons";
import { cn } from "@/ui/utils";
import type { HarnessId } from "@/harness/catalog";
import { FxLogo } from "../FxLogo";
import { MARKS } from "../providerMarks";

const LOGOS: Record<Exclude<HarnessId, "fx">, { path: string; hex: string }> = {
  claude: siClaudecode,
  codex: { path: MARKS.openai, hex: "000000" },
  opencode: siOpencode,
  pi: siPi,
};

export function HarnessMark({ id, size = "md", on = false, className }: { id: HarnessId; size?: "sm" | "md"; on?: boolean; className?: string }) {
  const logo = id === "fx" ? null : LOGOS[id];
  // A black mark follows the text colour, so it shows in dark mode too.
  const brand = logo && logo.hex !== "000000" ? `#${logo.hex}` : undefined;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-md bg-muted text-foreground transition-[filter,opacity] duration-200 motion-reduce:transition-none",
        !on && "opacity-75 grayscale group-hover:opacity-100 group-hover:grayscale-0 group-focus-visible:opacity-100 group-focus-visible:grayscale-0",
        size === "sm" ? "size-4 rounded-sm" : "size-7",
        className,
      )}
    >
      {logo
        ? <svg viewBox="0 0 24 24" className={cn("fill-current", size === "sm" ? "size-2.5" : "size-3.5")} style={brand ? { color: brand } : undefined}><path d={logo.path} /></svg>
        : <FxLogo className={size === "sm" ? "h-2" : "h-3"} />}
    </span>
  );
}
