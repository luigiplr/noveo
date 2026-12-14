// What every stack shows while it starts, over the pane's boot scene (PaneScene): the spot the
// mark (or the stack's logo) forms in, and one line under it saying what it waits on. The
// preview (PreviewPane.tsx) and the WordPress pane (wp/WordPressPane.tsx) both use it, so a
// Next.js app and a WordPress site start the same way. The word ("Starting") is the address
// field's, not the scene's.
import { cn } from "@/ui/utils";
import { useSeconds } from "./useElapsed";

/** The line under the mark. Each new line fades up into place. */
export const BOOT_NOTE = "text-sm leading-6 tracking-[-0.006em] text-muted-foreground text-balance animate-in fade-in slide-in-from-bottom-1 duration-300";

export function BootStage({ word, children, className }: { word: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid size-full place-items-center overflow-auto p-8", className)}>
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <div data-scene-mark className="mb-7 size-36" />
        <span className="sr-only">{word}</span>
        <div className="mt-2.5 flex min-h-6 flex-col items-center">{children}</div>
      </div>
    </div>
  );
}

/** "Starting" in the address field while the stack starts, with the seconds since `since` (a Date.now time). */
export function StartingStatus({ since }: { since: number | null }) {
  const secs = useSeconds(since);
  return (
    <span className="flex items-center gap-2 bg-background px-2 text-xs font-medium text-muted-foreground">
      <span className="size-1.5 animate-pulse rounded-full bg-warn" aria-hidden />
      <span className="text-shimmer">Starting</span>
      <span className="text-muted-foreground/70 tabular-nums">{Math.floor(secs)}s</span>
    </span>
  );
}
