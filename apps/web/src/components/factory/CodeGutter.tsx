// The working scene's line numbers, as DOM text over the scene's editor (paneField.ts draws the
// window, the tab and the code in points). Points at this size smudge digits, so these are
// type. Laid out on the code's own grid (paneShapes.ts CODE, on the 1000 x 620 box), right-aligned
// to the gutter, sized with the box (a container: `cqw` is its width). A number shows once its
// line starts typing (codeGutterLines.ts), so the gutter never runs ahead of the code.
import { useSyncExternalStore } from "react";
import { gutterFirst, gutterLines, onGutterLines } from "./codeGutterLines";
import { CODE } from "./paneShapes";

/** The gutter's right edge and the type size, on the code's grid (paneField's name is b.h * 0.04; these are 0.72 of it). */
const RIGHT = 46, SIZE = `max(8.6px, ${(0.62 * 0.04 * 0.72 * 100).toFixed(3)}cqw)`;

export function CodeGutter() {
  const lines = useSyncExternalStore(onGutterLines, gutterLines, () => 0);
  const first = useSyncExternalStore(onGutterLines, gutterFirst, () => 1);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 select-none font-mono leading-none text-muted-foreground tabular-nums" style={{ fontSize: SIZE }}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="absolute -translate-y-1/2 animate-in fade-in duration-300" style={{ top: `${((CODE.top + i * CODE.step) / 620) * 100}%`, right: `${100 - RIGHT / 10}%` }}>
          {first + i}
        </span>
      ))}
    </div>
  );
}
