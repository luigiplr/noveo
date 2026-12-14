// The boot screen's backdrop: points that condense into Noveo's mark as Linux boots
// (voidField.ts, three.js, loaded only when this shows). It follows the boot log for its
// progress, puts the mark where the boot screen leaves room for it ([data-void-anchor]),
// and when the boot is done it completes the mark, fades into the preview and lets go of
// its WebGL context. With reduced motion it is the mark, still.
import { useEffect, useRef, useState } from "react";
import { bootLog, onBootLog } from "@/linux";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { Mark } from "./Mark";
import type { VoidScene as Scene } from "./voidField";

/**
 * How far a boot log line says the boot is (0..1), or null for a line that says nothing new.
 * Linux takes the first half of the mark (it boots in seconds once its disk is cached);
 * next dev's first compile, the long part of a first load, takes the rest.
 */
function stageOf(line: string): number | null {
  const l = line.replace(/^\[[^\]]*\]\s*/, "");
  if (l.startsWith("unkernel:")) return 0.03;
  if (l.startsWith("disk ")) return 0.05;
  const dl = l.match(/: (\d+)% of [\d.]+ MiB$/);
  if (dl) return 0.06 + (Number(dl[1]) / 100) * 0.12;
  if (/: done of [\d.]+ MiB$/.test(l)) return 0.18;
  if (l.startsWith("kernel worker started")) return 0.2;
  if (l.startsWith("compiling unkernel.wasm")) return 0.22;
  if (l.startsWith("unkernel.wasm compiled")) return 0.3;
  if (l.startsWith("guest memory")) return 0.32;
  if (l.startsWith("instantiating the kernel")) return 0.34;
  if (l.startsWith("booting:")) return 0.37;
  if (l.startsWith("Linux up")) return 0.5;
  if (l.startsWith("starting next dev")) return 0.58;
  if (l.startsWith("next dev answered")) return 1;
  return null;
}

/** Boot progress from the log and the boot steps; kernel console lines and next dev's compile time nudge it along. */
export function useBootProgress(active: boolean) {
  const [p, setP] = useState(0);
  const build = useFactory((s) => s.steps.find((x) => x.id === "build")?.state);
  const phase = useFactory((s) => s.phase);
  const turboAt = useFactory((s) => s.turboStartedAt);
  const turboReady = useFactory((s) => s.turboReady);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let best = 0, consoleLines = 0;
    const feed = (line: string) => {
      const s = stageOf(line);
      if (s !== null) best = Math.max(best, s);
      else if (best >= 0.37 && best < 0.5) best = Math.min(0.48, 0.37 + ++consoleLines * 0.003);
    };
    for (const l of bootLog()) feed(l);
    // oxlint-disable-next-line react/set-state-in-effect -- catches up on the log so far as the subscription starts
    setP(best);
    const off = onBootLog((l) => { feed(l); setP(best); });
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => { off(); clearInterval(t); };
  }, [active]);
  let floor = 0;
  if (build === "active") floor = 0.52;
  if (build === "done" || phase === "ready") floor = 0.56;
  // A first compile takes about 30 s: ease toward the end, as the Next.js banner's bar does.
  if (turboAt !== null) floor = Math.max(floor, 0.58 + 0.38 * (1 - Math.exp(-Math.max(0, now - turboAt) / 22_000)));
  if (turboReady) floor = 1;
  return Math.max(p, floor);
}

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function VoidScene({ active }: { active: boolean }) {
  const [mounted, setMounted] = useState(active);
  const [fading, setFading] = useState(false);
  const [still] = useState(reduced);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const progress = useBootProgress(mounted);
  const { resolved } = useTheme();
  const [anchor, setAnchor] = useState<[number, number, number] | null>(null);
  const [mask, setMask] = useState("none");
  const [tick, setTick] = useState(0);

  // Booting again: the scene comes back.
  if (active && (!mounted || fading)) {
    setMounted(true);
    setFading(false);
  }
  // Done booting: the mark completes, then the scene fades into the preview and goes.
  useEffect(() => {
    if (active || !mounted) return;
    scene.current?.setProgress(1);
    // The mark completes on its own ground, then the layer goes quickly, so it never sits over the app.
    const t1 = setTimeout(() => setFading(true), still ? 0 : 450);
    const t2 = setTimeout(() => setMounted(false), still ? 400 : 900);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [active, mounted, still]);

  // Where the boot screen leaves room for the mark.
  useEffect(() => {
    if (!mounted) return;
    const find = () => {
      const el = host.current?.parentElement?.querySelector<HTMLElement>("[data-void-anchor]");
      const box = host.current?.getBoundingClientRect();
      if (!el || !box) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      // The mark's unit (17 on its 64 grid): the mark reaches ~1.5 of them from the centre, so it fits the box.
      const next: [number, number, number] = [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2, (r.width / 2) * 0.7];
      setAnchor((a) => (a && a.every((v, i) => Math.abs(v - next[i]!) < 0.5) ? a : next));
      // Keep the drifting points off the boot text: a soft hole in the scene behind it.
      const text = host.current?.parentElement?.querySelector<HTMLElement>("[data-void-text]")?.getBoundingClientRect();
      const hole = text && text.width ? (() => {
        const cx = text.left - box.left + text.width / 2, cy = text.top - box.top + text.height / 2;
        const rx = text.width / 2 + 64, ry = text.height / 2 + 48;
        return `radial-gradient(${rx}px ${ry}px at ${cx}px ${cy}px, transparent 70%, black 100%)`;
      })() : "none";
      setMask((m) => (m === hole ? m : hole));
    };
    find();
    const t = setInterval(find, 250);
    return () => clearInterval(t);
  }, [mounted]);

  // The scene: three.js loads now, not with the page.
  useEffect(() => {
    if (!mounted || still) return;
    let gone = false;
    void import("./voidField").then(({ createVoidScene }) => {
      if (gone || !host.current) return;
      try {
        const into = host.current.querySelector<HTMLElement>("[data-void-canvas]") ?? host.current;
        scene.current = createVoidScene(into, { count: Math.round(Math.min(3200, Math.max(1600, (host.current.clientWidth * host.current.clientHeight) / 260))) });
      } catch (e) {
        console.warn("[factory] the boot scene has no WebGL", e);
        return;
      }
      setTick((n) => n + 1);
    });
    return () => {
      gone = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [mounted, still]);

  useEffect(() => { scene.current?.setProgress(active ? progress : 1); }, [progress, active, tick]);
  useEffect(() => { if (anchor) scene.current?.setAnchor(...anchor); }, [anchor, tick]);
  useEffect(() => {
    if (!scene.current) return;
    const css = getComputedStyle(document.documentElement);
    scene.current.setColors(css.getPropertyValue("--foreground").trim(), css.getPropertyValue("--agent").trim(), resolved === "dark");
  }, [resolved, tick]);

  if (!mounted) return null;
  return (
    <div ref={host} aria-hidden className={cn("void-scene z-10", fading && "opacity-0 [transition-delay:180ms]")}>
      {/* The ground stays opaque; only the points are masked off the text. */}
      <div className="absolute inset-0 bg-background" />
      <div className={cn("absolute inset-0 transition-opacity duration-200 ease-out", fading && "opacity-0")} style={{ maskImage: mask, WebkitMaskImage: mask }} data-void-canvas />
      {still && anchor && (
        <Mark
          className="absolute text-foreground/80"
          style={{ left: anchor[0] - anchor[2] * (32 / 17), top: anchor[1] - anchor[2] * (32 / 17), width: anchor[2] * (64 / 17), height: anchor[2] * (64 / 17) }}
          color
        />
      )}
    </div>
  );
}
