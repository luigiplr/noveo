// The right and left panes' header and their tab switch (App.tsx), shared with the landing's
// workspace demo (src/landing/WorkspaceDemo.tsx) so the two look the same.
import type React from "react";
import PictureInPicture2 from "lucide-react/icons/picture-in-picture-2";
import SquareTerminal from "lucide-react/icons/square-terminal";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/ui/utils";
import { FxLogo } from "./FxLogo";

export function PaneHeader({ children }: { children: React.ReactNode }) {
  return <div className="flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b pr-2 pl-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">{children}</div>;
}

export /**
 * The pane's tabs, a segmented control. `compact`: only the open tab shows its label, the others
 * their icon, and in a narrow pane (an `@container` under 640 px) the open one too.
 */
function HeaderTabs<T extends string>({ value, onChange, options, popped, disabled, compact, trailing }: {
  value: T; onChange: (v: T) => void; options: Array<[T, string, LucideIcon | null, React.ReactNode?]>; popped?: (v: T) => boolean; disabled?: (v: T) => boolean; compact?: boolean;
  /** A control inside a tab's segment, after its label (the harness chevron, App.tsx): raised with the tab. */
  trailing?: Partial<Record<T, React.ReactNode>>;
}) {
  return (
    // A segmented control: the tabs sit in a quiet track, the open one raised in it.
    <div role="tablist" className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5 dark:bg-muted/40">
      {options.map(([v, label, Icon, mark]) => {
        const on = value === v;
        const raised = on ? "bg-background text-foreground shadow-xs dark:bg-accent" : "text-muted-foreground hover:text-foreground";
        const extra = trailing?.[v];
        const tab = (
          <button type="button"
            key={v}
            role="tab"
            aria-selected={on}
            aria-label={compact && Icon ? label : undefined}
            title={compact && Icon && !on ? label : undefined}
            disabled={disabled?.(v)}
            onClick={() => onChange(v)}
            className={cn(
              compact && Icon && !on ? "px-2" : compact && Icon ? "px-2.5 @max-[640px]:px-2" : "px-2.5",
              "flex h-6 items-center gap-1.5 rounded-md text-xs font-medium outline-none transition-[color,background-color,box-shadow,opacity] duration-150 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40",
              extra ? (on ? "pr-1 text-foreground" : "pr-1 text-muted-foreground hover:text-foreground") : raised,
            )}
          >
            {mark ? (
              <>{mark}{label}</>
            ) : Icon ? (
              <>
                <Icon className={cn("size-3.5", on ? "opacity-80" : "opacity-60")} />
                {!compact ? label : on && <span className="@max-[640px]:hidden">{label}</span>}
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
        if (!extra) return tab;
        return (
          <div key={v} className={cn("flex h-6 items-center rounded-md transition-[background-color,box-shadow] duration-150", on && "bg-background shadow-xs dark:bg-accent")}>
            {tab}
            {extra}
          </div>
        );
      })}
    </div>
  );
}
