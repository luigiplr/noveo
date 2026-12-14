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
