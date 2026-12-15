// While Linux (and, for a WordPress site, PHP) starts, both panes wait on it: the preview's boot
// scene (PaneScene) takes the whole width below the top bar, a picture of the step Linux is on
// (linuxStages.ts: the image downloading, the kernel compiling, booting) formed in points over a
// field and morphing into the next, the line drawn in points under it, and a bar with how far it is. The
// panes under it are hidden so their own scenes rest. It fades out once everything is up.
// A boot that waits on another tab or fails isn't covered: the panes say what to do then.
import { useEffect, useState, type ReactNode } from "react";
import { siPhp } from "simple-icons";
import { useFactory } from "@/ui/factory";
import { useHost } from "@/wp/host";
import { cn } from "@/ui/utils";
import { SCENE_LINE } from "../BootStage";
import { PaneScene } from "../PaneScene";
import { useBootProgress } from "../VoidScene";
import { stagePicture, useLinuxStage, usePacedStage } from "./linuxStages";

/** Linux is on its way up, with nothing for the visitor to act on. */
function useLinuxStarting(): boolean {
  return useFactory((s) => !s.linuxReady && s.phase === "booting" && !s.bootProblem && !s.bootWaiting);
}

/** line: what is starting, drawn in points; logo: a 24-unit SVG path formed from points; progress: 0..1. */
export type TakeoverState = { line: string; logo: string; progress: number };

/**
 * Whether the start screen covers the panes, and what it shows. Linux first; a WordPress site's PHP
 * starts once Linux is up (src/wp/controller.ts), so it is covered until PHP is up too. With fx
 * it's PHP's logo throughout (the site is what's starting); with a CLI, Linux's start, then PHP's.
 */
export function useTakeover(cli: boolean): { on: boolean; state: TakeoverState } {
  const linux = useLinuxStarting();
  const booted = useFactory((s) => s.linuxReady);
  const wp = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind === "wordpress");
  const php = useHost((h) => (h.phase === "off" || h.phase === "loading" || h.phase === "booting" ? h.caption || "Starting PHP" : null));
  const phpFraction = useHost((h) => h.fraction);
  // The page's first start only (a site opened later shows its own start in its pane), and not
  // past a minute and a half after Linux is up: a host that never starts says so in the pane.
  const [first, setFirst] = useState(true);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!booted || !wp) return;
    const t = setTimeout(() => setLate(true), 90_000);
    return () => clearTimeout(t);
  }, [booted, wp]);
  // Linux's own steps (the image downloading, the kernel compiling, booting), each its picture,
  // each shown for a moment at least: the sequence may finish just after Linux is up.
  const { stage, downloading } = useLinuxStage(first);
  const shownStage = usePacedStage(booted ? "up" : stage, first);
  // With fx a site shows PHP's logo throughout; otherwise Linux's steps come first.
  const steps = !wp || cli;
  const machineOn = linux || (steps && booted && shownStage !== "up");
  const on = first && (machineOn || (wp && php !== null && (booted || linux) && !late));
  if (first && booted && !on) setFirst(false);
  // The boot log's measure (the disk's download, the kernel's compile, its boot) reaches 0.5 at
  // "Linux up"; the rest is the dev server's, which the preview shows.
  const linuxProgress = Math.min(1, useBootProgress(first) * 2);
  const machine = stagePicture(shownStage, downloading);
  const showPhp = wp && !(steps && machineOn);
  const line = !showPhp ? machine.line : linux ? "Starting WordPress" : php ?? "Starting PHP";
  // A site: Linux is the first half, PHP the second.
  const progress = !wp ? linuxProgress : linux ? linuxProgress * 0.5 : 0.5 + phpFraction * 0.5;
  return { on, state: { line, logo: showPhp ? siPhp.path : machine.logo, progress } };
}

export function LinuxTakeover({ on, state, children }: { on: boolean; state: TakeoverState; children?: ReactNode }) {
  const [mounted, setMounted] = useState(on);
  // Never backwards (a new stage starts at its own zero): the bar holds until it is passed.
  const [shown, setShown] = useState(0);
  const pct = Math.round(Math.max(shown, state.progress) * 100);
  if (pct / 100 !== shown) setShown(pct / 100);
  if (on && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      className={cn("absolute inset-0 z-40 bg-background transition-opacity duration-300", !on && "pointer-events-none opacity-0")}
      onTransitionEnd={(e) => { if (!on && e.target === e.currentTarget) setMounted(false); }}
    >
      <PaneScene mode={on ? "boot" : null} logo={state.logo} word="" />
      <div className="absolute inset-0 z-30">
        <div className="grid size-full place-items-center overflow-auto p-8">
        <div className="flex w-full max-w-md flex-col items-center text-center">
          {/* Where the picture forms (PaneScene reads it): larger than a pane's mark, the screen is the stage. */}
          <div data-scene-mark className="mb-9 size-56 max-sm:size-40" />
          <p key={state.line} data-scene-word role="status" className={SCENE_LINE}>{state.line}</p>
          <div data-void-text="tight" className="mt-4 flex items-center gap-3">
            <div role="progressbar" aria-label={state.line} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-0.5 w-40 overflow-hidden rounded-full bg-muted">
              <div className="h-full origin-left rounded-full bg-agent transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${pct / 100})` }} />
            </div>
            <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{pct}%</span>
          </div>
          {children && <div data-void-text="tight" className="mt-4">{children}</div>}
        </div>
        </div>
      </div>
    </div>
  );
}
