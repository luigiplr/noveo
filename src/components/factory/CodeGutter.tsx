// The working scene's line numbers, as DOM text over the scene's editor (paneField.ts draws the
// window, the tab and the code in points). Points at this size smudge digits, so these are
// type. Laid out on the code's own grid (paneShapes.ts CODE, on the 1000 x 620 box), right-aligned
// to the gutter, sized with the box (a container: `cqw` is its width).
import { CODE, CODE_LINES } from "./paneShapes";

/** The gutter's right edge and the type size, on the code's grid (paneField's name is b.h * 0.04; these are 0.72 of it). */
const RIGHT = 46, SIZE = `max(8.6px, ${(0.62 * 0.04 * 0.72 * 100).toFixed(3)}cqw)`;

export function CodeGutter() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none font-mono leading-none text-muted-foreground tabular-nums" style={{ fontSize: SIZE }}>
      {Array.from({ length: CODE_LINES }, (_, i) => (
        <span key={i} className="absolute -translate-y-1/2" style={{ top: `${((CODE.top + i * CODE.step) / 620) * 100}%`, right: `${100 - RIGHT / 10}%` }}>
          {i + 1}
        </span>
      ))}
    </div>
  );
}
