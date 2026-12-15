import type { CSSProperties } from "react";
import { RIDGES, RIDGE_FROM, RIDGE_SCALE, RIDGE_STEP } from "./ridgeHeights";

// The hero's ridges at dusk without WebGL, and under the shader until it draws (ridge.js): the same
// sky, glow, ridge lines and mist, worked out from the shader's own numbers, so the shader taking
// over changes nothing you can see. The viewBox is the shader's space (the hero's height is 1 unit
// and x runs out from its middle), and `slice` crops its sides the way the shader's wider or
// narrower canvas does. On load each ridge settles a few pixels, the near ones furthest.

const S = RIDGE_SCALE;
const W = Math.round(-2 * RIDGE_FROM * S);
const VIEW = `0 0 ${W} ${S}`;

type RGB = readonly [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const css = (c: RGB) => `rgb(${c.map((v) => Math.round(Math.min(255, v))).join(" ")})`;

/** The shader's sky at height `y` (0 at the bottom, 1 at the top). */
function sky(y: number): RGB {
  let c = mix([70, 88, 110], [47, 64, 86], smooth(0.5, 1, y));
  c = mix([135, 138, 150], c, smooth(0.3, 0.52, y));
  return mix([214, 172, 142], c, smooth(0.22, 0.36, y));
}
const SKY = Array.from({ length: 41 }, (_, i) => ({ at: i / 40, color: css(sky(1 - i / 40)) }));
// The glow over the horizon: exp(-3.2r) of a warm white, added (plus-lighter) like the shader's,
// on an ellipse 1.5 of its r across.
const GLOW_R = 1.5;
const GLOW = Array.from({ length: 13 }, (_, i) => {
  const k = 0.32 * Math.exp(-3.2 * GLOW_R * (i / 12)) * 255;
  return { at: i / 12, color: css([k, k * 0.82, k * 0.62]) };
});

// Mist's mean over the ridges: the shader's 0.35 + 0.5 × its noise, whose mean is about 0.47.
const MIST = 0.35 + 0.5 * 0.47;
const LAYERS = RIDGES.map((row, i) => {
  const d = i / 4;
  const path = `M0 ${S - row[0]!}${row.slice(1).map((h, j) => `l${Math.round(RIDGE_STEP * S)} ${row[j]! - h}`).join("")}V${S}H0Z`;
  return {
    path,
    fill: css(mix([124, 142, 163], [10, 11, 12], Math.pow(d, 0.8))),
    mist: css(mix([190, 178, 172], [60, 74, 90], d)),
    mistAmount: +(MIST * (1 - d * 0.9)).toFixed(3),
    // How far it settles on load: the near ridges move more, so the hills seem to have depth.
    rise: [2, 3, 5, 7, 10][i]!,
  };
});

export function Ridges() {
  return (
    <div className="d-ridges" aria-hidden="true">
      <svg viewBox={VIEW} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="d-ridges-sky" x1="0" y1="0" x2="0" y2="1">
            {SKY.map((s) => <stop key={s.at} offset={s.at} stopColor={s.color} />)}
          </linearGradient>
          <radialGradient id="d-ridges-glow">
            {GLOW.map((s) => <stop key={s.at} offset={s.at} stopColor={s.color} />)}
          </radialGradient>
        </defs>
        <rect width={W} height={S} fill="url(#d-ridges-sky)" />
        <ellipse cx={W / 2} cy={S * 0.7} rx={(GLOW_R / 0.55) * S} ry={(GLOW_R / 1.6) * S} fill="url(#d-ridges-glow)" style={{ mixBlendMode: "plus-lighter" }} />
      </svg>
      {LAYERS.map((l, i) => (
        <svg key={i} className="d-ridge" viewBox={VIEW} preserveAspectRatio="xMidYMid slice" style={{ "--rise": `${l.rise}px` } as CSSProperties}>
          {/* The shader mixes mist in over 0.16 below each crest: the ridge's shape blurred down that
              far is how deep each point sits, and the mist goes in by that much. */}
          <filter id={`d-ridges-mist-${i}`} x="0" y="-0.05" width="1" height="1.1" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation={`0 ${Math.round((0.16 * S) / Math.sqrt(12))}`} />
            <feOffset dy={0.08 * S} result="depth" />
            <feFlood floodColor={l.mist} floodOpacity={l.mistAmount} />
            <feComposite in2="depth" operator="in" />
            <feComposite in2="SourceGraphic" operator="over" />
            <feComposite in2="SourceAlpha" operator="in" />
            <feGaussianBlur stdDeviation={0.0015 * S} />
          </filter>
          <path d={l.path} fill={l.fill} filter={`url(#d-ridges-mist-${i})`} />
        </svg>
      ))}
    </div>
  );
}
