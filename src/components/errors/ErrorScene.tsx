"use client";
// The error pages' picture: the status code and the mark in points (errorPoints.ts), with
// `three` loaded only here. Until the scene draws, the box keeps its size and shows nothing,
// so the page never jumps. Without WebGL (or if its context is lost) it shows the plain
// digits instead. Reduced motion gets the settled picture, drawn once.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/ui/utils";

type Mood = "calm" | "broken";

/** Follows the `dark` class the layout's theme script puts on <html>. */
function useDarkClass() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.classList.contains("dark"));
    read();
    const watch = new MutationObserver(read);
    watch.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => watch.disconnect();
  }, []);
  return dark;
}

export function ErrorScene({ code, mood, className }: { code: string; mood: Mood; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const dark = useDarkClass();
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el || dark === null || plain) return;
    let gone = false, scene: { dispose(): void } | null = null;
    const font = import("./errorPoints").then(async (mod) => {
      // The digits are sampled from Geist: wait for it, but not for long.
      await Promise.race([document.fonts?.load(mod.SCENE_FONT, code), new Promise((r) => setTimeout(r, 1200))]).catch(() => {});
      return mod;
    });
    void font.then(({ createErrorScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene = createErrorScene(el, {
          code, mood, dark,
          still: matchMedia("(prefers-reduced-motion: reduce)").matches,
          ink: v("--foreground"),
          accent: v(mood === "broken" ? "--destructive" : "--agent"),
          onLost: () => setPlain(true),
        });
      } catch (e) {
        console.warn("[error page] no points without WebGL", e);
        setPlain(true);
      }
    }, () => { if (!gone) setPlain(true); });
    return () => { gone = true; scene?.dispose(); };
  }, [code, mood, dark, plain]);

  return (
    <div aria-hidden className={cn("relative h-[160px] w-full sm:h-[230px]", className)}>
      {plain ? <PlainCode code={code} mood={mood} /> : <div ref={box} className="absolute inset-0" />}
    </div>
  );
}

/** The fallback: the code in large type and the mark beside it. */
function PlainCode({ code, mood }: { code: string; mood: Mood }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-[0.3em] text-[88px] leading-none font-semibold tracking-[-0.04em] tabular-nums sm:text-[140px]">
      <span>{code}</span>
      <svg viewBox="11 10 47 45" className="h-[0.72em] w-auto" aria-hidden>
        <path d="M14 52V30a14 14 0 0 1 28 0v22" fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" />
        <circle cx="52" cy="16" r="5.5" className={mood === "broken" ? "fill-destructive" : "fill-agent"} />
      </svg>
    </div>
  );
}
