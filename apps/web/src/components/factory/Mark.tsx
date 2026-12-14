import type { CSSProperties, SVGProps } from "react";

/** Noveo's mark, the Arch, on a 64 grid: a lowercase n drawn as one stroke, and a dot. */
const ARCH_PATH = "M14 52V30a14 14 0 0 1 28 0v22";
const ARCH_DOT = { cx: 52, cy: 16, r: 5 } as const;

type Props = {
  className?: string;
  style?: CSSProperties;
  /** The dot in the accent blue, as the mark always has it. Off only where one colour is a must. */
  color?: boolean;
  strokeWidth?: number;
  /** Extra props for the stroke (a draw animation, a dash pattern). */
  stroke?: SVGProps<SVGPathElement>;
  /** Extra props for the dot. */
  dot?: SVGProps<SVGCircleElement>;
};

export function Mark({ className, style, color = true, strokeWidth = 6, stroke, dot }: Props) {
  return (
    <svg viewBox="0 0 64 64" className={className} style={style} aria-hidden fill="none">
      <path d={ARCH_PATH} stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" {...stroke} />
      <circle {...ARCH_DOT} fill="currentColor" className={color ? "fill-[#3b6cf6] dark:fill-[#6f95ff]" : undefined} {...dot} />
    </svg>
  );
}
