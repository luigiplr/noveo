// Linux's memory as a slider over MEMORY_CHOICES (src/linuxConfig.ts), with the risky low end in
// red. Settings → Linux (the default, a project's own) and the low-memory offer use it.
// shadcn's Slider gives the thumb, keys and dragging; its track and range are hidden and drawn
// here instead, because the range would cover the red zone and the track has no room for marks:
// a muted rail, the risky zone tinted red, the fill (red inside the zone, the foreground past
// it), and a mark at each whole GB (the steps between are quarters). Places follow the thumb's
// centre, which Radix keeps inside the track: half a thumb in from either end.
import { Slider } from "@/components/ui/slider";
import { MEMORY_CHOICES } from "@/linuxConfig";
import { cn } from "@/ui/utils";

export const gb = (mib: number) => `${+(mib / 1024).toFixed(2)} GB`;

/** Where fraction `f` of the scale is, as a CSS length: the thumb (16 px) stays inside the track. */
const at = (f: number) => `calc(8px + (100% - 16px) * ${f})`;

export function MemorySlider({ value, onChange, risky, id, label, className }: {
  value: number;
  onChange: (mib: number) => void;
  /** Choices too small to be safe; the risky ones are the low end of the scale. */
  risky: (mib: number) => boolean;
  id?: string;
  label: string;
  className?: string;
}) {
  const steps = MEMORY_CHOICES.length - 1;
  const index = Math.max(0, MEMORY_CHOICES.indexOf(value));
  const last = MEMORY_CHOICES.findLastIndex(risky);
  // The zone reaches halfway to the first safe choice, so each risky choice sits inside it.
  const edge = last < 0 ? 0 : Math.min(1, (last + 0.5) / steps);
  const filled = index / steps;
  const bad = risky(value);
  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">
        <div aria-hidden className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-muted">
          {edge > 0 && <div className="absolute inset-y-0 left-0 bg-destructive/25" style={{ width: at(edge) }} />}
          <div
            className={cn("absolute inset-y-0 left-0 transition-[width] duration-150", bad ? "bg-destructive" : "bg-foreground/80")}
            style={{ width: at(filled) }}
          />
          {!bad && edge > 0 && <div className="absolute inset-y-0 left-0 bg-destructive/80" style={{ width: at(Math.min(edge, filled)) }} />}
        </div>
        {MEMORY_CHOICES.map((m, i) => m % 1024 === 0 && (
          <span
            key={m} aria-hidden
            className={cn("absolute top-1/2 size-1 -translate-1/2 rounded-full", i <= index ? "bg-background/70" : risky(m) ? "bg-destructive/60" : "bg-foreground/25")}
            style={{ left: at(i / steps) }}
          />
        ))}
        <Slider
          id={id} aria-label={label} aria-valuetext={gb(value)} min={0} max={steps} step={1} value={[index]}
          onValueChange={([i = 0]) => onChange(MEMORY_CHOICES[i]!)}
          className={cn(
            "[&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-track]]:bg-transparent",
            bad && "[&_[data-slot=slider-thumb]]:border-destructive",
          )}
        />
      </div>
      <div className="relative h-4 text-2xs tabular-nums" aria-hidden>
        {MEMORY_CHOICES.map((m, i) => m % 1024 === 0 && (
          <span
            key={m}
            className={cn(
              "absolute top-0",
              i === 0 ? "left-0" : i === steps ? "right-0" : "-translate-x-1/2",
              risky(m) ? "text-destructive" : "text-muted-foreground",
              m === value && "font-medium text-foreground",
              m === value && risky(m) && "text-destructive",
            )}
            style={i === 0 || i === steps ? undefined : { left: at(i / steps) }}
          >{gb(m)}</span>
        ))}
      </div>
    </div>
  );
}
