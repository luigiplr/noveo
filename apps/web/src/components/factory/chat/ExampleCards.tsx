// The empty chat's examples: a card each, with a small dotted sketch of the app that acts itself
// out (the ring fills, the card moves across the board), so they read as things to start from
// rather than tags. A click puts the full prompt in the composer to edit. Web stacks share one
// set; a mobile app (Expo) and WordPress code each get examples of their own (exampleSketches.ts).
// The sketches move as points on one three.js canvas over the row (exampleScene.ts); with
// reduced motion, without WebGL, or until it loads, they're the same paths drawn still.
import { useEffect, useId, useRef, useState } from "react";
import { useAui } from "@assistant-ui/react";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { examplesFor, type Shape } from "./exampleSketches";
import type { ExampleScene } from "./exampleScene";

/** Dotted strokes, like the preview's idle scene; the accent marks the one part that matters. */
const dots = { fill: "none", strokeLinecap: "round", strokeDasharray: "0.4 3.4" } as const;

function StillSketch({ shapes }: { shapes: Shape[] }) {
  return (
    <svg viewBox="0 0 160 84" aria-hidden="true" className="absolute inset-0 size-full">
      {shapes.map((s, i) => (
        <path key={i} {...dots} d={s.d} strokeWidth={s.width ?? 1.4} className={s.accent ? "stroke-agent" : "stroke-muted-foreground/60"} />
      ))}
    </svg>
  );
}

const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ExampleCards({ kind }: { kind?: string }) {
  const aui = useAui();
  const examples = examplesFor(kind);
  const grid = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const [scene, setScene] = useState<ExampleScene | null>(null);
  const { resolved } = useTheme();
  const id = useId();

  // One canvas for the row, made when the cards show (three loads then) and gone with them.
  useEffect(() => {
    if (reduced()) return;
    let live = true, made: ExampleScene | null = null;
    void import("./exampleScene").then(({ createExampleScene }) => {
      const el = grid.current, boxes = slots.current.filter((s): s is HTMLDivElement => !!s);
      if (!live || !el || boxes.length !== examples.length) return;
      try { made = createExampleScene(el, boxes, examples, { onLost: () => { if (live) setScene(null); } }); setScene(made); }
      catch (e) { console.warn("[examples] still sketches without WebGL", e); }
    });
    return () => { live = false; made?.dispose(); setScene(null); };
  }, [examples]);

  useEffect(() => {
    if (!scene) return;
    const css = getComputedStyle(document.documentElement);
    scene.setColors({ muted: css.getPropertyValue("--muted-foreground").trim(), accent: css.getPropertyValue("--agent").trim() });
  }, [scene, resolved]);

  return (
    <>
      <div className="mt-5 text-2xs font-medium tracking-wider text-muted-foreground uppercase">Try an example</div>
      <div ref={grid} className="relative mt-2 grid grid-cols-3 gap-2">
        {examples.map((ex, i) => (
          <button
            key={ex.label}
            type="button"
            onClick={() => {
              aui.composer.setText(ex.prompt);
              document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
            }}
            aria-labelledby={`${id}-${i}`}
            aria-describedby={`${id}-${i}-blurb`}
            onPointerEnter={() => scene?.setHover(i)}
            onPointerLeave={() => scene?.setHover(null)}
            onFocus={() => scene?.setHover(i)}
            onBlur={() => scene?.setHover(null)}
            className="group flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-1.5 text-left transition-colors hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            <div aria-hidden="true" ref={(el) => { slots.current[i] = el; }} className="relative h-16 w-full rounded-md bg-surface sm:h-20">
              <div className={cn("absolute inset-0 transition-opacity duration-300 group-hover:opacity-100 sm:opacity-80", scene && "opacity-0 sm:opacity-0 group-hover:opacity-0")}>
                <StillSketch shapes={ex.shapes} />
              </div>
            </div>
            <span className="flex min-w-0 flex-col gap-0.5 px-1 pb-1">
              <span id={`${id}-${i}`} className="truncate text-ui font-medium">{ex.label}</span>
              <span id={`${id}-${i}-blurb`} className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{ex.blurb}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
