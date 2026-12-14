// The model menu's empty state picture (modelsScene.ts), loaded when it shows. Nothing without WebGL.
import { useEffect, useRef } from "react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";

export function ModelsPicture({ className }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false, scene: { dispose(): void } | null = null;
    void import("./modelsScene").then(({ createModelsScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene = createModelsScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), accent: v("--agent") });
      } catch (e) { console.warn("[models] no picture without WebGL", e); }
    });
    return () => { gone = true; scene?.dispose(); };
  }, [resolved]);
  return <div ref={box} aria-hidden className={cn("relative", className)} />;
}
