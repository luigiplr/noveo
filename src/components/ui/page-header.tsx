// The title block at the top of a settings page or a dialog section.
import * as React from "react"
import { cn } from "@/ui/utils"

function PageHeader({
  title,
  description,
  actions,
  as: Tag = "h2",
  className,
}: {
  /** Leave out where a tab or the dialog already names the page; the description still shows. */
  title?: React.ReactNode
  description?: React.ReactNode
  /** Buttons on the right of the title. */
  actions?: React.ReactNode
  as?: "h2" | "h3"
  className?: string
}) {
  return (
    <div data-slot="page-header" className={cn("flex items-start justify-between gap-3", className)}>
      <div className="min-w-0 space-y-1">
        {title && <Tag className="text-title font-medium tracking-tight">{title}</Tag>}
        {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

/** A group heading inside a page (smaller than PageHeader), e.g. "Notifications". */
function SectionTitle({ className, ...props }: React.ComponentProps<"h3">) {
  // oxlint-disable-next-line jsx-a11y/heading-has-content -- the content comes in props.children
  return <h3 data-slot="section-title" className={cn("text-ui font-medium", className)} {...props} />
}

export { PageHeader, SectionTitle }
