// Links inside UI copy. Inline: underlined in the text's own color. External: a quiet "Get a key ↗"
// that opens a new tab.
import * as React from "react"
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import { cn } from "@/ui/utils"

function TextLink({ className, ...props }: React.ComponentProps<"a">) {
  // oxlint-disable-next-line jsx-a11y/anchor-has-content -- the content comes in props.children
  return <a data-slot="text-link" className={cn("text-foreground underline decoration-foreground/35 underline-offset-2 hover:decoration-foreground", className)} {...props} />
}

function ExternalLink({ className, children, ...props }: Omit<React.ComponentProps<"a">, "target" | "rel">) {
  return (
    <a data-slot="external-link" target="_blank" rel="noreferrer" className={cn("inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground", className)} {...props}>
      {children}
      <ArrowUpRight className="size-3" aria-hidden />
    </a>
  )
}

export { TextLink, ExternalLink }
