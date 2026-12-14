// What every stack shows while it starts, over the pane's boot scene (PaneScene): the spot the
// mark (or the stack's logo) forms in, and one line under it saying what it waits on. The
// preview (PreviewPane.tsx) and the WordPress pane (wp/WordPressPane.tsx) both use it, so a
// Next.js app and a WordPress site start the same way. The word ("Starting") is the address
// field's, not the scene's.
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useSeconds } from "./useElapsed";

/** The line under the mark. Each new line fades up into place. */
export const BOOT_NOTE = "text-sm leading-6 tracking-[-0.006em] text-muted-foreground text-balance animate-in fade-in slide-in-from-bottom-1 duration-300";

/**
 * A line the boot scene draws in points (PaneScene reads [data-scene-word]): the DOM text is
 * invisible, and only sets the points' place and size. Screen readers still read it.
 */
export const SCENE_LINE = "text-heading leading-7 font-medium tracking-tight text-transparent select-none";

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

/** What the preview is starting now (Linux, the app, its dev server named by its stack), for the address field. */
export function useBootStepLabel(): string | undefined {
  const step = useFactory((s) => s.steps.find((x) => x.state === "active" || x.state === "error") ?? s.steps.find((x) => x.state === "pending"));
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  if (!step) return undefined;
  if (step.id === "turbo") return isFrameworkKind(kind) ? FRAMEWORKS[kind].label : step.label;
  return step.label;
}

/**
 * "Starting" in the address field while the stack starts, then what it is on now (`detail`: a
 * step, or how far along), and the seconds since `since` (a Date.now time).
 */
export function StartingStatus({ since, detail }: { since: number | null; detail?: string }) {
  const secs = useSeconds(since);
  return (
    <span className="flex items-center gap-2 bg-background px-2 text-xs font-medium text-muted-foreground">
      <span className="size-1.5 animate-pulse rounded-full bg-warn" aria-hidden />
      <span className="text-shimmer">Starting</span>
      {detail && <span className="truncate text-foreground/80">{detail}</span>}
      <span className="text-muted-foreground/70 tabular-nums">{Math.floor(secs)}s</span>
    </span>
  );
}
