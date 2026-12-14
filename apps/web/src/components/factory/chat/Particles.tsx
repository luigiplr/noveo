// The working indicator: a few points swirling in the agent's colour. A 2D canvas, not WebGL:
// it is 16 px and lives beside a line of text, where a WebGL context would cost far more than
// it draws. DPR capped at 2, still for reduced motion; requestAnimationFrame stops in hidden tabs.
import { useEffect, useRef } from "react";
import { cn } from "@/ui/utils";

const N = 14;
// Each point: its start angle, radius, speed and phase (fixed, so every indicator looks alike).
const POINTS = Array.from({ length: N }, (_, i) => ({
  a: (i / N) * Math.PI * 2,
  r: 0.45 + (0.45 * ((i * 7) % N)) / N,
  s: 0.7 + ((i * 5) % N) / N,
  p: i * 1.7,
}));

export function Particles({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const size = c.clientWidth || 16;
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = c.height = Math.round(size * dpr);
    ctx.scale(dpr, dpr);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const h = size / 2;
    let color = getComputedStyle(c).color;
    let frame = 0;
    let raf = 0;
    const draw = (t: number) => {
      // The theme can change mid-turn: its colour is read again now and then, not every frame.
      if (++frame % 60 === 0) color = getComputedStyle(c).color;
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = color;
      for (const d of POINTS) {
        const angle = d.a + t * 0.0018 * d.s;
        const r = h * 0.9 * (d.r + 0.15 * Math.sin(t * 0.003 + d.p));
        ctx.globalAlpha = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 0.004 + d.p));
        ctx.beginPath();
        ctx.arc(h + Math.cos(angle) * r, h + Math.sin(angle) * r, size / 18, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };
    draw(1000);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden className={cn("size-4 shrink-0 text-agent", className)} />;
}
