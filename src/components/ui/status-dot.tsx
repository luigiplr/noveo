// A 6px dot for state at a glance: connected, unsaved, failing. Pair it with a label or an
// aria-label; color alone never carries the meaning.
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/ui/utils"

const statusDotVariants = cva("inline-block size-1.5 shrink-0 rounded-full", {
  variants: {
    tone: {
      ok: "bg-ok",
      warn: "bg-warn",
      error: "bg-destructive",
      agent: "bg-agent",
      muted: "bg-foreground/20",
      dirty: "bg-foreground/60",
    },
    pulse: { true: "animate-pulse motion-reduce:animate-none", false: "" },
  },
  defaultVariants: { tone: "ok", pulse: false },
})

function StatusDot({ tone, pulse, className, label, ...props }: Omit<React.ComponentProps<"span">, "children"> & VariantProps<typeof statusDotVariants> & { label?: string }) {
  return (
    <span
      data-slot="status-dot"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(statusDotVariants({ tone, pulse }), className)}
      {...props}
    />
  )
}

export { StatusDot, statusDotVariants }
