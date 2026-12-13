// The ground and the points behind the preview's states after boot (paneField.ts): the empty
// page, the agent building, an error. One scene for all of them: a change of state morphs the
// points, and when the app's page has something on it the scene fades out and lets go of its
// WebGL context. It reads the state's layout from the DOM: [data-scene-mark] (where the ∅
// drifts), [data-scene-box] (where the page is built) and [data-void-text] (kept clear of
// points, as the boot scene does). Paused while the pane is out of sight (checked with the
// layout, four times a second); with reduced motion
// one still frame; without WebGL a dotted SVG.
import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import type { PaneField, PaneMode } from "./paneField";
import { handoff } from "./paneHandoff";
import { ASPECT, PAGES } from "./paneSkeleton";

/** Starts loading the scene (and three) ahead of time: the boot screen calls it, so the handover from it is instant. */
export const preloadPaneScene = () => void import("./paneField").catch(() => {});

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Layout = { mark: [number, number, number] | null; box: [number, number, number] | null; mask: string };
const same = (a: Layout, b: Layout) => a.mask === b.mask && JSON.stringify([a.mark, a.box]) === JSON.stringify([b.mark, b.box]);

/** A hole in the points over each text block: an ellipse that holds the whole box, fading out past it. */
function holes(texts: DOMRect[], box: DOMRect): string {
  const g = texts.filter((t) => t.width && t.height).map((t) => {
    const cx = t.left - box.left + t.width / 2, cy = t.top - box.top + t.height / 2;
    const rx = t.width / 2 * Math.SQRT2 + 56, ry = t.height / 2 * Math.SQRT2 + 32;
    // The box's corner sits on the clear part's edge.
    const f = Math.min(0.94, Math.hypot(t.width / 2 / rx, t.height / 2 / ry));
    return `radial-gradient(${rx.toFixed(1)}px ${ry.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, transparent ${(f * 100).toFixed(1)}%, black 100%)`;
  });
  return g.length ? g.join(", ") : "none";
}

export function PaneScene({ mode }: { mode: PaneMode | null }) {
  const [mounted, setMounted] = useState(mode !== null);
  const [shown, setShown] = useState<PaneMode | null>(mode);
  const [leaving, setLeaving] = useState(false);
  const [still] = useState(reduced);
  const [gl, setGl] = useState<"pending" | "ok" | "none">("pending");
  const [layout, setLayout] = useState<Layout>({ mark: null, box: null, mask: "none" });
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const scene = useRef<PaneField | null>(null);
  const { resolved } = useTheme();
  const modeNow = useRef(mode);
  modeNow.current = mode;
  // Straight after boot the boot scene's ground and points are still up: ours shows once the
  // scene has taken them over, so the mark never blinks.
  const [handover] = useState(() => handoff.active && mode !== null);

  // In with the state at once (the ground covers the app straight away); out with a fade.
  useEffect(() => {
    if (mode) { setMounted(true); setLeaving(false); setShown(mode); scene.current?.setMode(mode); return; }
    if (!mounted) return;
    setLeaving(true);
    scene.current?.setMode(null);
    const t = setTimeout(() => setMounted(false), 420);
    return () => clearTimeout(t);
  }, [mode, mounted]);

  // The state's layout, from the DOM over the scene.
  useEffect(() => {
    if (!mounted) return;
    const find = () => {
      if (!host.current?.isConnected) return;
      const root = host.current?.parentElement, box = host.current?.getBoundingClientRect();
      if (!root || !box?.width) return;
      const m = root.querySelector<HTMLElement>("[data-scene-mark]")?.getBoundingClientRect();
      const b = root.querySelector<HTMLElement>("[data-scene-box]")?.getBoundingClientRect();
      const texts = [...root.querySelectorAll<HTMLElement>("[data-void-text]")].map((e) => e.getBoundingClientRect());
      const next: Layout = {
        mark: m?.width ? [m.left - box.left + m.width / 2, m.top - box.top + m.height / 2, (m.width / 2) * 0.7] : null,
        box: b?.width ? [b.left - box.left, b.top - box.top, b.width] : null,
        mask: holes(texts, box),
      };
      setLayout((l) => (same(l, next) ? l : next));
      // Out of sight (the Linux or Files tab, the other pane fullscreen, a hidden ancestor): no frames.
      const fs = host.current!.ownerDocument.fullscreenElement;
      scene.current?.setVisible(host.current!.getClientRects().length > 0 && !(fs && !fs.contains(host.current)));
    };
    find();
    const t = setInterval(find, 250);
    return () => clearInterval(t);
  }, [mounted, shown, gl]);

  // The scene: three loads now, not with the page.
  useEffect(() => {
    if (!mounted) return;
    let gone = false;
    void import("./paneField").then(({ createPaneField }) => {
      if (gone || !canvas.current || !host.current) return;
      try {
        const area = host.current.clientWidth * host.current.clientHeight;
        scene.current = createPaneField(canvas.current, { count: Math.round(Math.min(4200, Math.max(2000, area / 200))), still, mode: modeNow.current });
        setGl("ok");
      } catch (e) {
        console.warn("[factory] the pane scene has no WebGL", e);
        setGl("none");
      }
    }, () => setGl("none"));
    return () => {
      gone = true;
      scene.current?.dispose();
      scene.current = null;
      setGl("pending");
    };
  }, [mounted, still]);

  useEffect(() => { if (gl === "ok" && mode) scene.current?.setMode(mode); }, [gl, mode]);
  useEffect(() => { if (gl === "ok" && layout.mark) scene.current?.setMark(...layout.mark); }, [gl, layout.mark]);
  useEffect(() => { if (gl === "ok" && layout.box) scene.current?.setBox(...layout.box); }, [gl, layout.box]);
  useEffect(() => {
    if (gl !== "ok") return;
    const doc = host.current?.ownerDocument ?? document;
    const css = getComputedStyle(doc.documentElement);
    const v = (k: string) => css.getPropertyValue(k).trim();
    scene.current?.setColors(v("--foreground"), v("--agent"), v("--destructive"), resolved === "dark");
  }, [gl, resolved]);

  if (!mounted) return null;
  const mask = layout.mask;
  return (
    <div ref={host} aria-hidden className={cn("void-scene pane-scene z-20", leaving && "opacity-0")}>
      <div className={cn("absolute inset-0 bg-background", handover && gl === "pending" && "opacity-0")} />
      <div
        ref={canvas}
        className="absolute inset-0"
        style={{ maskImage: mask, WebkitMaskImage: mask, maskComposite: "intersect", WebkitMaskComposite: "source-in" }}
      >
        {gl === "none" && <Fallback mode={shown} layout={layout} still={still} />}
      </div>
    </div>
  );
}

/** Without WebGL: the mark, or the page being built, in dots. Nothing behind an error. */
function Fallback({ mode, layout, still }: { mode: PaneMode | null; layout: Layout; still: boolean }) {
  if (mode === "empty" && layout.mark) {
    const [x, y, r] = layout.mark, s = r * (64 / 17);
    return (
      <svg viewBox="0 0 64 64" className="absolute text-foreground/35" style={{ left: x - s / 2, top: y - s / 2, width: s, height: s }} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="0 4.5">
        <circle cx="32" cy="32" r="17" />
        <path d="M47.5 8.5 16.5 55.5" />
      </svg>
    );
  }
  if (mode === "working" && layout.box) {
    const [x, y, w] = layout.box;
    // The same SVG the points are sampled from (paneSkeleton.ts), our own static markup.
    return (
      <div
        className={cn("pane-scene-build absolute text-foreground/45", still && "pane-scene-still")}
        style={{ left: x, top: y, width: w, height: w * ASPECT }}
        dangerouslySetInnerHTML={{ __html: PAGES[0] }}
      />
    );
  }
  return null;
}
