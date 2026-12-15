// The ground and the points around the app's preview (paneField.ts): Linux starting, nothing
// built yet, the agent at work, an error. One scene for all of them: a change of state morphs
// the points, and when the app's page has something on it the scene fades out and lets go of its
// WebGL context. It reads the state's layout from the DOM: [data-scene-mark] (where the mark
// forms), [data-scene-word] (the word under it), [data-scene-box] (the picture: an app, or
// code), [data-scene-caption] (the words under that), [data-scene-meter] (a boot's progress bar), and [data-void-text] (DOM text, kept clear
// of points, as the boot scene does). Paused while the pane is out of sight (checked with the
// layout, four times a second); with reduced motion one still frame; without WebGL, dotted SVG.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { Mark } from "./Mark";
import type { Box, Outline, PaneField, PaneLayout, PaneMode } from "./paneField";
import { ASPECT, UI_SETS, code, type UiSet } from "./paneShapes";
import { useCodePage, type CodePage } from "./paneCode";
import { useBootProgress } from "./VoidScene";
import { TermText, useTermLines, type TermLine } from "./WorkTerminal";
import { showIdleExample } from "./idleExample";

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** text: the words in [data-scene-word], when the DOM names them (the boot line), drawn in points in place of `word`. */
type Found = PaneLayout & { mask: string; text?: string };

/** A hole in the points over each DOM text block: an ellipse that holds the whole box, fading out past it. */
function holes(texts: HTMLElement[], box: DOMRect): string {
  const g = texts.map((el) => [el.getBoundingClientRect(), el.dataset.voidText === "tight"] as const).filter(([t]) => t.width && t.height).map(([t, tight]) => {
    const cx = t.left - box.left + t.width / 2, cy = t.top - box.top + t.height / 2;
    // A small line beside the scene's own words ("tight") gets a close fit, so it never bites into them.
    const rx = tight ? t.width / 2 * 1.12 + 4 : t.width / 2 * Math.SQRT2 + 56, ry = tight ? t.height / 2 * 1.7 + 4 : t.height / 2 * Math.SQRT2 + 32;
    // The box's corner sits on the clear part's edge.
    const f = Math.min(0.94, Math.hypot(t.width / 2 / rx, t.height / 2 / ry));
    return `radial-gradient(${rx.toFixed(1)}px ${ry.toFixed(1)}px at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, transparent ${(f * 100).toFixed(1)}%, black 100%)`;
  });
  return g.length ? g.join(", ") : "none";
}

/** Seconds the scene takes to leave: the ground and the points dissolve together, and the app comes up through them. */
const LEAVE_MS = 400;

/** logo: while the stack itself starts, its logo (a 24-unit SVG path) forms in place of the mark. */
/** meter: a boot's progress (0..1), drawn in points where [data-scene-meter] sits. */
export function PaneScene({ mode, activity = "", word = "Starting", outline = null, logo = null, meter = 0 }: { mode: PaneMode | null; activity?: string; word?: string; outline?: Outline | null; logo?: string | null; meter?: number }) {
  const [mounted, setMounted] = useState(mode !== null);
  const [shown, setShown] = useState<PaneMode | null>(mode);
  const [leaving, setLeaving] = useState(false);
  const [still] = useState(reduced);
  const [gl, setGl] = useState<"pending" | "ok" | "none">("pending");
  const [found, setFound] = useState<Found>({ mask: "none" });
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const scene = useRef<PaneField | null>(null);
  const visible = useRef(false);
  const making = useRef(false);
  const [gen, setGen] = useState(0);
  const { resolved } = useTheme();
  // The latest, for the scene when it loads.
  const modeNow = useRef(mode);
  const outlineNow = useRef(outline);
  const logoNow = useRef(logo);
  const meterNow = useRef(meter);
  const bootNow = useRef({ p: 0, word });
  useLayoutEffect(() => {
    modeNow.current = mode;
    outlineNow.current = outline;
    logoNow.current = logo;
    meterNow.current = meter;
  });
  const progress = useBootProgress(mode === "boot");
  const term = useTermLines();
  const page = useCodePage();

  // In with the state at once (the ground covers the app straight away); out with a fade.
  if (mode && (!mounted || leaving || shown !== mode)) {
    setMounted(true);
    setLeaving(false);
    setShown(mode);
  } else if (!mode && mounted && !leaving) setLeaving(true);
  useEffect(() => {
    // The outline before the mode: a reveal must start on the page's shape, not morph to nothing first.
    if (mode) { scene.current?.setOutline(outlineNow.current); scene.current?.setMode(mode); return; }
    if (!mounted) return;
    scene.current?.setMode(null);
    const t = setTimeout(() => setMounted(false), LEAVE_MS + 50);
    return () => clearTimeout(t);
  }, [mode, mounted]);

  // The state's layout, from the DOM over the scene.
  useEffect(() => {
    if (!mounted) return;
    const find = () => {
      if (!host.current?.isConnected) return;
      const root = host.current.parentElement, pane = host.current.getBoundingClientRect();
      if (!root || !pane.width) return;
      const rel = (sel: string): Box | undefined => {
        const el = root.querySelector<HTMLElement>(sel), r = el?.getBoundingClientRect();
        if (!el || !r?.width) return undefined;
        // A DOM copy of the words sets their size: the points are drawn at its font size.
        const px = el.textContent?.trim() ? parseFloat(getComputedStyle(el).fontSize) : undefined;
        return { x: r.left - pane.left, y: r.top - pane.top, w: r.width, h: r.height, ...(px ? { px } : {}) };
      };
      const m = rel("[data-scene-mark]");
      const next: Found = {
        mark: m && [m.x + m.w / 2, m.y + m.h / 2, (m.w / 2) * 0.7],
        word: rel("[data-scene-word]"),
        text: root.querySelector("[data-scene-word]")?.textContent?.trim() || undefined,
        box: rel("[data-scene-box]"),
        uis: (root.querySelector("[data-scene-box]")?.getAttribute("data-uis") as UiSet | null) ?? undefined,
        caption: rel("[data-scene-caption]"),
        term: rel("[data-scene-term]"),
        meter: rel("[data-scene-meter]"),
        mask: holes([...root.querySelectorAll<HTMLElement>("[data-void-text]")], pane),
      };
      setFound((f) => (JSON.stringify(f) === JSON.stringify(next) ? f : next));
      // Out of sight (the Linux or Files tab, the other pane fullscreen, a hidden ancestor): no frames.
      const fs = host.current.ownerDocument.fullscreenElement;
      const seen = host.current.getClientRects().length > 0 && !(fs && !fs.contains(host.current));
      visible.current = seen;
      scene.current?.setVisible(seen);
      // Shown with no scene of its own (it waited while hidden, or another pane's took the renderer): make it.
      if (seen && gl !== "none" && !scene.current && !making.current) setGen((g) => g + 1);
    };
    find();
    const t = setInterval(find, 250);
    return () => clearInterval(t);
  }, [mounted, shown, gl]);

  // The scene: three loads now, not with the page. Only while it shows: the WordPress pane and the
  // hidden preview under it share one renderer (paneGl.ts), and a hidden scene must not take it.
  useEffect(() => {
    if (!mounted || !visible.current) return;
    let gone = false;
    making.current = true;
    void import("./paneField").then(({ createPaneField }) => {
      making.current = false;
      if (gone || !canvas.current || !host.current) return;
      try {
        const area = host.current.clientWidth * host.current.clientHeight;
        const field = createPaneField(canvas.current, {
          count: Math.round(Math.min(6400, Math.max(3200, area / 120))), still, mode: null,
          onRevoke: () => { if (scene.current === field) { scene.current = null; field.dispose(); setGl("pending"); } },
          onIdle: showIdleExample,
        });
        scene.current = field;
        // The theme before the first frame (the effect below keeps it in step after).
        themeScene(scene.current, host.current, document.documentElement.classList.contains("dark"));
        // The page to outline first, then the state: a reveal starts on the page's shape, not on nothing.
        // The logo, the line and how far along before the state: a scene made again (another pane took
        // the renderer, then gave it back) starts where it was, never on the mark and "Starting".
        scene.current.setLogo(logoNow.current);
        scene.current.setMeter(meterNow.current);
        scene.current.setBoot(bootNow.current.p, bootNow.current.word);
        scene.current.setOutline(outlineNow.current);
        scene.current.setMode(modeNow.current);
        setGl("ok");
      } catch (e) {
        console.warn("[factory] the pane scene has no WebGL", e);
        setGl("none");
      }
    }, () => { making.current = false; setGl("none"); });
    return () => {
      gone = true;
      making.current = false;
      scene.current?.dispose();
      scene.current = null;
      setGl("pending");
    };
  }, [mounted, still, gen]);

  const { mask, text, ...boxes } = found;
  const said = text ?? word;
  const bootP = logo ? 1 : progress;
  useLayoutEffect(() => { bootNow.current = { p: bootP, word: said }; });
  const layoutKey = JSON.stringify(boxes);
  useEffect(() => { if (gl === "ok") scene.current?.setLayout(JSON.parse(layoutKey)); }, [gl, layoutKey]);
  useEffect(() => { if (gl === "ok") scene.current?.setOutline(outline); }, [gl, outline]);
  useEffect(() => { if (gl === "ok" && mode) scene.current?.setMode(mode); }, [gl, mode]);
  // Linux's progress forms the mark; a stack's logo shows once Linux is up, so it's whole.
  useEffect(() => { if (gl === "ok") scene.current?.setBoot(bootP, said); }, [gl, bootP, said]);
  useEffect(() => { if (gl === "ok") scene.current?.setLogo(logo); }, [gl, logo]);
  useEffect(() => { if (gl === "ok") scene.current?.setMeter(meter); }, [gl, meter]);
  useEffect(() => { if (gl === "ok") scene.current?.setActivity(activity); }, [gl, activity]);
  useEffect(() => { if (gl === "ok") scene.current?.setTerminal(term); }, [gl, term]);
  // The page is the same while its call is (paneField compares keys).
  useEffect(() => { if (gl === "ok") scene.current?.setCode(page); }, [gl, page]);
  useEffect(() => {
    if (gl === "ok" && scene.current && host.current) themeScene(scene.current, host.current, resolved === "dark");
  }, [gl, resolved]);

  if (!mounted) return null;
  return (
    <div ref={host} aria-hidden className={cn("void-scene pane-scene z-20", leaving && "opacity-0")} style={leaving ? { transition: `opacity ${LEAVE_MS}ms cubic-bezier(.4,0,.2,1)` } : undefined}>
      <div className="absolute inset-0 bg-background" />
      <div ref={canvas} className="absolute inset-0" style={{ maskImage: mask, WebkitMaskImage: mask, maskComposite: "intersect", WebkitMaskComposite: "source-in" }}>
        {gl === "none" && <Fallback mode={shown} found={found} word={said} term={term} page={page} logo={logo} />}
      </div>
    </div>
  );
}

/** The scene's colours from the theme's tokens, read where the pane is (it may be popped out). */
function themeScene(scene: PaneField, host: HTMLElement, dark: boolean) {
  const css = getComputedStyle(host.ownerDocument.documentElement);
  const v = (k: string) => css.getPropertyValue(k).trim();
  scene.setColors(v("--foreground"), v("--agent"), v("--destructive"), dark, v("--ok"));
}

/** Without WebGL: the mark and its word, an app, or code, in dots and plain text. Nothing behind an error. */
function Fallback({ mode, found, word, term, page, logo }: { mode: PaneMode | null; found: Found; word: string; term: TermLine[]; page: CodePage | null; logo?: string | null }) {
  if (mode === "boot" && found.mark && logo) {
    const [x, y, r] = found.mark, s = r * 2.3, wb = found.word;
    return (
      <>
        <svg viewBox="0 0 24 24" className="absolute fill-current text-foreground/40" style={{ left: x - s / 2, top: y - s / 2, width: s, height: s }} aria-hidden><path d={logo} /></svg>
        {wb && <p className="absolute text-center text-[22px] font-medium tracking-tight" style={{ left: wb.x, top: wb.y, width: wb.w, lineHeight: `${wb.h}px` }}>{word}</p>}
      </>
    );
  }
  // The n (x 28 on the mark's 64 grid) over the spot, as the points are (voidField.ts markPoint): the box moves 4/64 right.
  if (mode === "boot" && found.mark) {
    const [x, y, r] = found.mark, s = r * (64 / 17), wb = found.word;
    return (
      <>
        <Mark className="absolute text-foreground/40" style={{ left: x - s / 2 + (s * 4) / 64, top: y - s / 2, width: s, height: s }} strokeWidth={2.2} stroke={{ strokeDasharray: "0 4.5" }} dot={{ r: 2.5 }} />
        {wb && <p className="absolute text-center text-[22px] font-medium tracking-tight" style={{ left: wb.x, top: wb.y, width: wb.w, lineHeight: `${wb.h}px` }}>{word}</p>}
      </>
    );
  }
  const b = found.box;
  if ((mode === "idle" || mode === "working") && b) {
    const c = found.caption, set = UI_SETS[found.uis ?? "web"], first = set.uis[0]!; // every set has its UIs
    return (
      <>
        <div
          className={cn("pane-scene-dots absolute text-foreground/45", mode === "working" && "pane-scene-code")}
          style={{ left: b.x, top: b.y, width: b.w, height: b.w * (mode === "idle" ? set.aspect : ASPECT) }}
          // Our own static markup (paneShapes.ts).
          dangerouslySetInnerHTML={{ __html: mode === "idle" ? first.svg : code(0, page?.rows.map((row) => row.text)).svg }}
        />
        {mode === "working" && found.term && <TermText lines={term} style={{ left: found.term.x, top: found.term.y, width: found.term.w, height: found.term.h }} />}
        {mode === "idle" && c && <p className="absolute text-center text-[20px] font-medium tracking-tight" style={{ left: c.x, top: c.y, width: c.w, lineHeight: `${c.h}px` }}>{first.name}</p>}
      </>
    );
  }
  return null;
}
