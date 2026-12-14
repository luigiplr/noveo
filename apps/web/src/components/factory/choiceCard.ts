// A whole-card radio's look (Radix RadioGroup items with artwork, which shadcn has no part for):
// the New project dialog's stack and start pickers, and the welcome's "What are we building today?".
import { cn } from "@/ui/utils";

export const CHOICE_CARD = cn(
  "rounded-lg border bg-background text-left outline-none transition-[border-color,box-shadow,background-color] duration-150",
  "hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60",
  "data-[state=checked]:border-foreground data-[state=checked]:bg-accent/60 data-[state=checked]:shadow-[0_0_0_1px_var(--color-foreground)]",
);
