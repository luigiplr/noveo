// Over the CLI pane's terminal from the spawn until the CLI first prints: the harness's logo and
// "Starting <name>" in points (harnessStartScene.ts, loaded when it shows). When `done` turns on,
// the points blow away and the overlay goes, so the terminal shows through with no flash. Without
// WebGL, the mark and the words in the DOM.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/ui/theme";
import type { CliId } from "@/harness/catalog";
import { HarnessMark } from "./HarnessMark";
import { brandColor, LOGOS } from "./harnessLogos";
import type { StartScene } from "./harnessStartScene";

export function HarnessStarting({ id, name, done }: { id: CliId; name: string; done: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<StartScene | null>(null);
  const [flat, setFlat] = useState(false);
  const [gone, setGone] = useState(false);
  const { resolved } = useTheme();
  const text = `Starting ${name}`;
  // Once the CLI has printed, no new scene is made (a theme change while it leaves would build the logo again).
  const leaving = useRef(done);
  useEffect(() => { leaving.current = done; }, [done]);

  useEffect(() => {
    const el = box.current;
    if (!el || gone || leaving.current) return;
    let off = false;
    void import("./harnessStartScene").then(({ createStartScene }) => {
      if (off || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      const logo = LOGOS[id];
      try {
        scene.current = createStartScene(el, {
          still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", logo: logo.path,
          logoColor: brandColor(logo) ?? v("--foreground"), textColor: v("--foreground"), accent: v("--agent"), text,
        });
      } catch (e) { console.warn("[harness] no starting picture without WebGL", e); setFlat(true); }
    });
    return () => { off = true; scene.current?.dispose(); scene.current = null; };
  }, [id, text, resolved, gone]);

  useEffect(() => {
    if (!done || gone) return;
    // The scene calls back when its points have gone; a paused loop (pane hidden) or no scene at all mustn't keep the overlay up.
    const t = setTimeout(() => setGone(true), 900);
    if (scene.current) scene.current.leave(() => setGone(true));
    else setGone(true);
    return () => clearTimeout(t);
  }, [done, gone]);

  if (gone) return null;
  return (
    <div role="status" className="absolute inset-0 z-10 bg-term">
      <span className="sr-only">{text}</span>
      <div ref={box} aria-hidden className="absolute inset-0" />
      {flat && (
        <div aria-hidden className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-ui text-muted-foreground">
          <HarnessMark id={id} on className="size-12 [&_svg]:size-7" />
          {text}…
        </div>
      )}
    </div>
  );
}
