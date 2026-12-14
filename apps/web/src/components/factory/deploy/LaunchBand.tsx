// The band at the top of the Deploy dialog: the provider's mark in points (launchField.ts).
// three loads on first open; the scene, and its one WebGL context, go when the dialog closes.
import { useEffect, useRef, useState } from "react";
import { CHECK_PATH, CROSS_PATH } from "@/deploy/logos";
import { targetOf } from "@/deploy/targets";
import type { ProviderId } from "@/deploy/types";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { LaunchMode, LaunchScene } from "./launchField";
import { bridgeTrio, type Trio, type TrioMark } from "./trio";
import { Logo } from "./Logo";

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `trio`: the three marks of the sign-in mode (./trio.ts signInTrio); bridge mode makes its own from `provider`. */
export function LaunchBand({ provider, mode, trio, className }: { provider: ProviderId; mode: LaunchMode; trio?: Trio; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<LaunchScene | null>(null);
  // No WebGL here, or the browser took the context back (it keeps only so many per page):
  // the mark drawn plainly, so the band never sits empty.
  const [plain, setPlain] = useState(false);
  const { resolved } = useTheme();
  const trioKey = mode === "bridge" ? `bridge:${provider}` : mode === "signin" && trio ? JSON.stringify(trio) : "";
  const [shown, setShown] = useState<Trio | null>(null);
  const [shownKey, setShownKey] = useState("");
  if (trioKey !== shownKey) {
    setShownKey(trioKey);
    setShown(mode === "bridge" ? bridgeTrio(targetOf(provider)) : mode === "signin" && trio ? trio : null);
  }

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
    else if (shown) scene.setTrio(shown.marks);
    else scene.setShape(targetOf(provider).logo, { evenodd: !!targetOf(provider).logoEvenOdd, accent: targetOf(provider).logoAccent });
    scene.setMode(mode);
  }, [scene, provider, mode, shown]);

  return (
    <div aria-hidden className={cn("relative overflow-hidden", className)}>
      {/* The scene and a faint pool of light under the mark, faded out at the bottom so the band
          melts into the dialog instead of ending on a line. The captions stay outside the fade. */}
      <div
        ref={host}
        className="absolute inset-0 bg-[radial-gradient(38%_55%_at_50%_62%,color-mix(in_oklch,var(--agent)_7%,transparent),transparent)] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
      />
      {shown && <TrioLabels trio={shown} plain={plain} />}
      {plain && !shown && (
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

/**
 * The three marks' captions, under the scene's marks (launchField.ts spreads them by
 * min(32%, 200px) from the centre). Without WebGL the marks are drawn here too.
 */
function TrioLabels({ trio, plain }: { trio: Trio; plain: boolean }) {
  const at = ["calc(50% - min(32%, 200px))", "50%", "calc(50% + min(32%, 200px))"];
  return (
    <>
      {plain && <div className="absolute top-[46%] right-[calc(50%-min(32%,200px))] left-[calc(50%-min(32%,200px))] border-t border-dashed border-agent/50" />}
      {trio.labels.map((label, i) => (
        <div key={label.text} className="absolute bottom-2 flex -translate-x-1/2 flex-col items-center gap-2" style={{ left: at[i] }}>
          {plain && <span className="grid size-10 place-items-center rounded-lg bg-background text-foreground"><MarkSvg mark={trio.marks[i]!} /></span>}
          <span className="flex items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground">
            {label.text}
            {label.icon && <svg viewBox="0 0 24 24" aria-hidden className="size-3 fill-current text-foreground/80"><path d={label.icon} /></svg>}
          </span>
        </div>
      ))}
    </>
  );
}

function MarkSvg({ mark }: { mark: TrioMark }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-7">
      {mark.stroke
        ? <path d={mark.path} fill="none" stroke="currentColor" strokeWidth={mark.stroke} strokeLinecap="round" strokeLinejoin="round" />
        : <path d={mark.path} fill="currentColor" fillRule={mark.evenodd ? "evenodd" : undefined} />}
      {mark.accent && <path d={mark.accent} className="fill-agent" />}
    </svg>
  );
}
