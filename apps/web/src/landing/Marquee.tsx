"use client";
// A row of links that scrolls on its own only when it doesn't fit (the hero's "Built on" strip):
// a ResizeObserver compares the row with its box, and only then a second copy (hidden from screen
// readers and from the tab order) joins it so the loop is seamless. It pauses on hover and focus;
// reduced motion gets a row you can scroll by hand instead.
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Marquee({ items, label }: { items: Array<{ key: string; node: ReactNode }>; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const [run, setRun] = useState(false);
  useEffect(() => {
    const b = box.current, r = row.current;
    if (!b || !r || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const one = run ? r.scrollWidth / 2 : r.scrollWidth;
      setRun(one > b.clientWidth + 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches);
    };
    // The box and the row both: the row grows when the fonts and icons arrive.
    const ro = new ResizeObserver(check);
    ro.observe(b);
    ro.observe(r);
    check();
    void document.fonts?.ready.then(check);
    return () => ro.disconnect();
  }, [run]);
  return (
    <div ref={box} className="mq" data-run={run ? "" : undefined}>
      <ul ref={row} className="mq-track" aria-labelledby={label}>
        {items.map((it) => <li key={it.key}>{it.node}</li>)}
        {run && items.map((it) => <li key={`${it.key}-2`} aria-hidden="true" inert>{it.node}</li>)}
      </ul>
    </div>
  );
}

export const MARQUEE_CSS = `
/* The strip is held to the page's width (it would otherwise grow to the row's), so a row that
   doesn't fit overflows the box, which turns the marquee on, rather than widening the page. */
.d-built { width: 100%; box-sizing: border-box; min-width: 0; }
.mq { width: 100%; max-width: 100%; min-width: 0; display: flex; justify-content: center; }
.d-built .mq-track { flex-wrap: nowrap; justify-content: flex-start; width: max-content; }
.mq[data-run] { justify-content: flex-start; overflow: hidden;
  -webkit-mask: linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent); mask: linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent); }
.mq[data-run] .mq-track { animation: mq-run 45s linear infinite; padding-right: 36px; }
.mq[data-run]:hover .mq-track, .mq[data-run]:focus-within .mq-track { animation-play-state: paused; }
@keyframes mq-run { to { transform: translateX(-50%); } }
@media (prefers-reduced-motion: reduce) { .mq { overflow-x: auto; justify-content: flex-start; } }
`;
