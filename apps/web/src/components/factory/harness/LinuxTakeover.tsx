// While Linux starts for a CLI harness, both panes wait on it: one picture takes the whole width
// below the top bar (linuxBootScene.ts, loaded when it shows) with a line on what's going on,
// and the panes under it are hidden so their own pictures rest. It fades out once Linux is up.
// A boot that waits on another tab or fails isn't covered: the preview says what to do then.
import { useEffect, useRef, useState } from "react";
import { EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { useBootProgress } from "../VoidScene";
import type { BootPicture } from "./linuxBootScene";

/** Linux is on its way up, with nothing for the visitor to act on. */
export function useLinuxStarting(): boolean {
  return useFactory((s) => !s.linuxReady && s.phase === "booting" && !s.bootProblem && !s.bootWaiting);
}

export function LinuxTakeover({ on, name }: { on: boolean; name: string }) {
  const [mounted, setMounted] = useState(on);
  if (on && !mounted) setMounted(true);
  if (!mounted) return null;
  return <Takeover leaving={!on} name={name} onGone={() => setMounted(false)} />;
}

function Takeover({ leaving, name, onGone }: { leaving: boolean; name: string; onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<BootPicture | null>(null);
  // The boot log's progress runs to 0.5 at "Linux up" (the rest is the dev server's).
  const progress = Math.min(1, useBootProgress(true) * 2);
  const now = useRef({ progress, leaving });
  const { resolved } = useTheme();

  useEffect(() => {
    now.current = { progress, leaving };
    scene.current?.set(progress, leaving);
  }, [progress, leaving]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./linuxBootScene").then(({ createLinuxBootScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createLinuxBootScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent"), progress: now.current.progress });
        scene.current.set(now.current.progress, now.current.leaving);
      } catch (e) { console.warn("[linux] no boot picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);

  return (
    <div
      className={cn("absolute inset-0 z-40 bg-background transition-opacity duration-500", leaving && "pointer-events-none opacity-0 delay-300")}
      onTransitionEnd={(e) => { if (leaving && e.target === e.currentTarget) onGone(); }}
    >
      <div ref={box} aria-hidden className="absolute inset-0" />
      <div role="status" className="absolute inset-x-4 top-[66%] flex flex-col items-center gap-1 text-center">
        <EmptyTitle>Starting Linux</EmptyTitle>
        <EmptyDescription>{name} opens once it’s running.</EmptyDescription>
      </div>
    </div>
  );
}
