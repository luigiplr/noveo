// A site's picture (siteScene.ts) in Project settings › Sites and in the Publish card for one site,
// loaded when it shows; the stage moves without remaking the scene. Without WebGL, a plain status
// dot stands in.
import { useEffect, useRef, useState } from "react";
import { StatusDot } from "@/components/ui/status-dot";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { SiteStage } from "./siteScene";

/** The stage for a site: online, publishing right now (not waiting its turn), failing. */
export const siteStage = (s: { live: boolean; busy: boolean; failing: boolean }): SiteStage => ({ live: s.live ? 1 : 0, busy: s.busy ? 1 : 0, error: s.failing ? 1 : 0 });

export function SitePicture({ stage, className }: { stage: SiteStage; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<{ set(s: SiteStage): void; dispose(): void } | null>(null);
  const latest = useRef(stage);
  const [flat, setFlat] = useState(false);
  const { resolved } = useTheme();
  useEffect(() => { latest.current = stage; scene.current?.set(stage); }, [stage]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("./siteScene").then(({ createSiteScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createSiteScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), ok: v("--ok"), bad: v("--destructive"), stage: latest.current });
      } catch (e) { console.warn("[sites] no picture without WebGL", e); setFlat(true); }
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);
  return (
    <div ref={box} aria-hidden className={cn("relative grid place-items-center", className)}>
      {flat && <StatusDot tone={stage.error > 0.5 ? "error" : stage.live > 0.5 ? "ok" : "muted"} />}
    </div>
  );
}
