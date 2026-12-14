"use client";
// The error pages' picture: the status code in points (errorPoints.ts), and the mark in points
// gathering into the header's logo slot ([data-error-logo], ErrorPage.tsx), with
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
  const anchor = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const dark = useDarkClass();
  const [plain, setPlain] = useState(false);

  useEffect(() => {
    const el = box.current;
    const at = anchor.current;
    if (!el || !at || dark === null || plain) return;
    const logo = document.querySelector<HTMLElement>("[data-error-logo]");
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
          code, mood, dark, box: at, logo,
          still: matchMedia("(prefers-reduced-motion: reduce)").matches,
          ink: v("--foreground"),
          accent: v(mood === "broken" ? "--destructive" : "--agent"),
          onLost: () => setPlain(true),
        });
        // The drawn logo gives way as the points gather into its place.
        logo?.setAttribute("data-live", "");
      } catch (e) {
        console.warn("[error page] no points without WebGL", e);
        setPlain(true);
      }
    }, () => { if (!gone) setPlain(true); });
    return () => { gone = true; scene?.dispose(); logo?.removeAttribute("data-live"); };
  }, [code, mood, dark, plain]);

  return (
    <div ref={anchor} aria-hidden className={cn("relative h-[160px] w-full sm:h-[230px]", className)}>
      {/* The canvas inside is fixed over the page (errorPoints.ts); this box is where the code goes. */}
      {plain ? <PlainCode code={code} /> : <div ref={box} />}
    </div>
  );
}

/** The fallback: the code in large type. */
function PlainCode({ code }: { code: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center text-[88px] leading-none font-semibold tracking-[-0.04em] tabular-nums sm:text-[140px]">
      {code}
    </div>
  );
}
