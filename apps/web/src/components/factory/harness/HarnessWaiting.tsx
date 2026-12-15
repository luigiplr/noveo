// The CLI pane while its CLI can't run yet: Linux still starting, or the CLI not downloaded or
// downloading. A picture in points (harnessScene.ts, loaded when it shows) over what's going on.
// Session lays it over the terminal while the CLI starts, until it prints. Every waiting state renders this one component, so the picture carries on from one state to
// the next instead of starting over. Without WebGL there's no picture; the words say it all.
import { useEffect, useRef, type ReactNode } from "react";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useTheme } from "@/ui/theme";
import type { WaitPhase } from "./harnessScene";

type Scene = { set(phase: WaitPhase, progress: number): void; dispose(): void };

export function HarnessWaiting({ phase, progress = 0, title, body, children }: { phase: WaitPhase; progress?: number; title: string; body?: string; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const now = useRef({ phase, progress });
  const { resolved } = useTheme();

  useEffect(() => {
    now.current = { phase, progress };
    scene.current?.set(phase, progress);
  }, [phase, progress]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./harnessScene").then(({ createHarnessScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createHarnessScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent"), ...now.current });
      } catch (e) { console.warn("[harness] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);

  return (
    <Empty className="h-full">
      <div ref={box} aria-hidden className="aspect-[2/1] w-full max-w-sm" />
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {body && <EmptyDescription>{body}</EmptyDescription>}
      </EmptyHeader>
      {children}
    </Empty>
  );
}
