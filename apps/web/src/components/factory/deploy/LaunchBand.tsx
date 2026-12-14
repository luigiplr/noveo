// The band at the top of the Deploy dialog: the provider's mark in points (launchField.ts).
// three loads on first open; the scene, and its one WebGL context, go when the dialog closes.
import { useEffect, useRef, useState } from "react";
import { CHECK_PATH, CROSS_PATH } from "@/deploy/logos";
import { targetOf } from "@/deploy/targets";
import type { ProviderId } from "@/deploy/types";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { LaunchMode, LaunchScene } from "./launchField";
import { Logo } from "./Logo";

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LaunchBand({ provider, mode, className }: { provider: ProviderId; mode: LaunchMode; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<LaunchScene | null>(null);
  // No WebGL here, or the browser took the context back (it keeps only so many per page):
  // the mark drawn plainly, so the band never sits empty.
  const [plain, setPlain] = useState(false);
  const { resolved } = useTheme();

  useEffect(() => {
    let live = true, made: LaunchScene | null = null;
    void import("./launchField").then(({ createLaunchScene }) => {
      if (!live || !host.current) return;
      try { made = createLaunchScene(host.current, { still: reduced(), onLost: () => { if (live) setPlain(true); } }); setScene(made); }
      catch (e) { console.warn("[deploy] no points picture without WebGL", e); setPlain(true); }
    });
    return () => { live = false; made?.dispose(); };
  }, []);

  useEffect(() => {
    if (!scene) return;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    scene.setColors({ fg: v("--foreground"), accent: v("--agent"), ok: v("--ok"), bad: v("--destructive"), dark: resolved === "dark" });
  }, [scene, resolved]);

  useEffect(() => {
    if (!scene) return;
    if (mode === "done") scene.setShape(CHECK_PATH, { stroke: 2.6 });
    else if (mode === "error") scene.setShape(CROSS_PATH, { stroke: 2.4 });
    else scene.setShape(targetOf(provider).logo, { evenodd: !!targetOf(provider).logoEvenOdd });
    scene.setMode(mode);
  }, [scene, provider, mode]);

  return (
    <div
      ref={host}
      aria-hidden
      className={cn(
        "relative overflow-hidden",
        // A faint pool of light under the mark.
        "bg-[radial-gradient(38%_55%_at_50%_62%,color-mix(in_oklch,var(--agent)_7%,transparent),transparent)]",
        className,
      )}
    >
      {plain && (
        <div className="absolute inset-0 grid place-items-center">
          {mode === "done" || mode === "error" ? (
            <svg viewBox="0 0 24 24" className={cn("size-10 fill-none stroke-current", mode === "done" ? "text-ok" : "text-destructive")} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d={mode === "done" ? CHECK_PATH : CROSS_PATH} /></svg>
          ) : (
            <Logo provider={provider} className={cn("size-10 text-foreground", mode === "launch" && "animate-pulse")} />
          )}
        </div>
      )}
    </div>
  );
}
