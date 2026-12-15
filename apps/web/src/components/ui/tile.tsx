// A choosable card: providers, sign-in options. shadcn's Item, outlined, as a button, with the
// selected state in the agent's color (DESIGN.md). Lay out the inside with Item's own parts.
// A tile is one fixed height, so its icon stays centred beside a title and description
// (Item's media otherwise moves to the top when there is a description).
import * as React from "react"
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import { Item } from "@/components/ui/item"
import { cn } from "@/ui/utils"

function Tile({ selected = false, className, children, ...props }: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <Item asChild variant="outline" size="sm" data-selected={selected || undefined} className={cn(
      "h-14 min-w-0 flex-nowrap gap-3 px-3 py-0 text-left disabled:opacity-50 [&_[data-slot=item-media]]:translate-y-0! [&_[data-slot=item-media]]:self-center!",
      selected ? "border-agent/55 bg-agent/[0.06]" : "hover:border-foreground/25 hover:bg-accent/50",
      className,
    )}>
      <button type="button" {...props}>{children}</button>
    </Item>
  )
}

/** An arrow that appears on hover or focus: "this opens something". */
function TileArrow({ className }: { className?: string }) {
  return <ArrowUpRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-visible/item:opacity-100", className)} />
}

export { Tile, TileArrow }
