// The wireframe pages the Working state builds, as SVG: paneField.ts parses them with three's
// SVGLoader and samples points along every stroke; without WebGL, PaneScene.tsx shows the
// same SVG, dotted. No three here, so the fallback stays small.
// Each element says when it is built (data-order, 0..1); the accent stroke is the agent's blue.
// The box is 1000 × 620 (ASPECT), origin top left.

export const ASPECT = 0.62;

const r = (x: number, y: number, w: number, h: number, o: number, accent = false) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" data-order="${o}"${accent ? " data-accent=\"1\"" : ""} style="animation-delay:${(o * 6.6).toFixed(2)}s" />`;
/** A line of text: thicker for a heading. */
const t = (x: number, y: number, w: number, o: number, sw = 4) =>
  `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" stroke-width="${sw}" data-order="${o}" style="animation-delay:${(o * 6.6).toFixed(2)}s" />`;
/** An image placeholder: a frame and a diagonal cross. */
const img = (x: number, y: number, w: number, h: number, o: number) =>
  r(x, y, w, h, o) + `<path d="M${x} ${y}L${x + w} ${y + h}M${x + w} ${y}L${x} ${y + h}" data-order="${o + 0.06}" style="animation-delay:${((o + 0.06) * 6.6).toFixed(2)}s" />`;
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 620" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">${body}</svg>`;

/** A landing page: nav, a hero with a call to action and a picture, three cards. */
const landing = svg([
  r(0, 0, 1000, 75, 0),
  r(25, 20, 35, 35, 0.05),
  t(75, 37.5, 110, 0.07, 6),
  t(660, 37.5, 70, 0.1),
  t(760, 37.5, 70, 0.11),
  t(860, 37.5, 90, 0.12),
  t(30, 160, 500, 0.2, 16),
  t(30, 205, 380, 0.25, 16),
  t(30, 255, 520, 0.3),
  t(30, 280, 400, 0.32),
  r(30, 315, 130, 42, 0.36, true),
  img(640, 120, 330, 240, 0.3),
  ...[0, 1, 2].map((i) => {
    const x = i * 345, o = 0.5 + i * 0.08;
    return r(x, 410, 310, 200, o) + img(x + 20, 425, 270, 90, o + 0.05) + t(x + 20, 545, 200, o + 0.1, 6) + t(x + 20, 575, 130, o + 0.12);
  }),
].join(""));

/** A dashboard: a sidebar, stat tiles, a chart and a list. */
const chart = [0.7, 0.55, 0.62, 0.38, 0.45, 0.22, 0.3, 0.12].map((v, i) => `${i ? "L" : "M"}${245 + (450 * i) / 7} ${300 + 280 * v}`).join("");
const dashboard = svg([
  r(0, 0, 190, 620, 0),
  r(25, 25, 30, 30, 0.04),
  ...[0, 1, 2, 3, 4].map((i) => t(30, 100 + i * 45, i % 2 ? 90 : 120, 0.06 + i * 0.02)),
  r(220, 0, 780, 60, 0.12),
  t(245, 30, 140, 0.15, 6),
  ...[0, 1, 2].map((i) => {
    const x = 220 + i * 265, o = 0.22 + i * 0.06;
    return r(x, 90, 245, 110, o) + t(x + 20, 120, 80, o + 0.04) + t(x + 20, 165, 130, o + 0.05, 14);
  }),
  r(220, 230, 500, 390, 0.45),
  t(245, 260, 120, 0.48, 6),
  `<path d="${chart}" data-order="0.52" data-accent="1" style="animation-delay:${(0.52 * 6.6).toFixed(2)}s" />`,
  r(750, 230, 250, 390, 0.6),
  ...[0, 1, 2, 3, 4, 5].map((i) => t(770, 270 + i * 55, i % 3 === 1 ? 130 : 180, 0.64 + i * 0.035)),
].join(""));

export const PAGES = [landing, dashboard];
