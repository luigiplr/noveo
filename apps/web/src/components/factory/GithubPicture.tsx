// Push to GitHub's picture (githubScene.ts), loaded when it shows; the stage moves without
// remaking the scene. Nothing without WebGL.
import { useEffect, useRef } from "react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { GithubStage } from "./githubScene";

export function GithubPicture({ stage, className }: { stage: GithubStage; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<{ set(s: GithubStage): void; dispose(): void } | null>(null);
  const latest = useRef(stage);
  const { resolved } = useTheme();
  useEffect(() => { latest.current = stage; scene.current?.set(stage); }, [stage]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./githubScene").then(({ createGithubScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createGithubScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent"), stage: latest.current });
      } catch (e) { console.warn("[github] no picture without WebGL", e); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);
  return <div ref={box} aria-hidden className={cn("relative", className)} />;
}
