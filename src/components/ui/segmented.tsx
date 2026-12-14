// A small set of choices where exactly one is on: theme, search provider, compare mode.
// Built on Radix ToggleGroup (roving focus, arrow keys); clicking the active item keeps it on.
import * as React from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"
import { cn } from "@/ui/utils"

type Option<T extends string> = { value: T; label: React.ReactNode; disabled?: boolean }

function Segmented<T extends string>({
  value,
  onValueChange,
  options,
  size = "default",
  fill = true,
  disabled,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: T
  onValueChange: (value: T) => void
  options: ReadonlyArray<Option<T>>
  /** default: a form control (h-8 items). sm: inline in a toolbar or pane header (h-6 items). */
  size?: "default" | "sm"
  /** Equal-width columns across the row (forms). false: sized to the labels (toolbars). */
  fill?: boolean
  disabled?: boolean
  className?: string
  "aria-label"?: string
  "aria-labelledby"?: string
}) {
  return (
    <ToggleGroupPrimitive.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onValueChange(v as T)}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      data-slot="segmented"
      data-size={size}
      className={cn(
        "bg-muted",
        size === "sm" ? "flex w-fit gap-0.5 rounded-md p-0.5" : "gap-1 rounded-lg p-1",
        size !== "sm" && (fill ? "grid grid-cols-[repeat(var(--segments),minmax(0,1fr))]" : "flex w-fit"),
        className,
      )}
      style={{ "--segments": options.length } as React.CSSProperties}
    >
      {options.map((o) => (
        <ToggleGroupPrimitive.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 truncate text-muted-foreground transition-colors outline-none",
            "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50",
            "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-input/40",
            size === "sm" ? "h-6 rounded px-2 text-xs data-[state=on]:font-medium" : "h-8 rounded-md px-2.5 text-ui",
          )}
        >
          {o.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  )
}

export { Segmented, type Option as SegmentedOption }
