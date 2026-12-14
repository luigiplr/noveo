// The right and left panes' header and their tab switch (App.tsx), shared with the landing's
// workspace demo (src/landing/WorkspaceDemo.tsx) so the two look the same.
import type React from "react";
import { PictureInPicture2, SquareTerminal, type LucideIcon } from "lucide-react";
import { cn } from "@/ui/utils";
import { FxLogo } from "./FxLogo";

export function PaneHeader({ children }: { children: React.ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b pr-2 pl-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">{children}</div>;
}

export /** Text tabs with a hairline under the active one, sitting on the header's bottom border. */
function HeaderTabs<T extends string>({ value, onChange, options, popped }: { value: T; onChange: (v: T) => void; options: Array<[T, string, LucideIcon | null]>; popped?: (v: T) => boolean }) {
  return (
    // A segmented control: the tabs sit in a quiet track, the open one raised in it.
    <div role="tablist" className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5 dark:bg-muted/40">
      {options.map(([v, label, Icon]) => {
        const on = value === v;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={cn(
              "flex h-6 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none transition-[color,background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring/50",
              on ? "bg-background text-foreground shadow-xs dark:bg-accent" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {Icon ? (
              <>
                <Icon className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
                {label}
              </>
            ) : v === "terminal" ? (
              <>
                <SquareTerminal className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
                <FxLogo className="h-3" title={label} />
              </>
            ) : (
              label
            )}
            {popped?.(v) && <PictureInPicture2 className="size-3 opacity-60" aria-label="in its own window" />}
          </button>
        );
      })}
    </div>
  );
}
