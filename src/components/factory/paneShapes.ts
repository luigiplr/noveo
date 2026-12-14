// The pictures the pane's points form (paneField.ts), as SVG in a 1000 × 620 box (ASPECT):
//   UIS   six kinds of app, as wireframes, that the idle pane morphs through: what you can build.
//   MOBILE_UIS  the same for a phone app (Expo), upright in a 1000 × 1400 box, drawn on the device's screen.
//   code  lines of code as bars, which the working pane types out.
// paneField.ts parses them with three's SVGLoader; without WebGL, PaneScene.tsx shows the same
// SVG, dotted. No three here, so the fallback stays small. The accent strokes are the agent's blue.

export const ASPECT = 0.62;

const acc = (on: boolean) => (on ? ' data-accent="1"' : "");
const r = (x: number, y: number, w: number, h: number, accent = false, rx = 6) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"${acc(accent)} />`;
const c = (x: number, y: number, rad: number, accent = false) => `<circle cx="${x}" cy="${y}" r="${rad}"${acc(accent)} />`;
/** A line of text: thicker for a heading. */
const t = (x: number, y: number, w: number, sw = 4, accent = false) => `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" stroke-width="${sw}"${acc(accent)} />`;
/** An image placeholder: a frame and a diagonal cross. */
const img = (x: number, y: number, w: number, h: number) => r(x, y, w, h) + `<path d="M${x} ${y}L${x + w} ${y + h}M${x + w} ${y}L${x} ${y + h}" />`;
const svg = (body: string[], h = 620) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${h}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">${body.join("")}</svg>`;
const range = (n: number) => [...Array(n).keys()];

const dashboard = svg([
  r(0, 0, 190, 620),
  r(25, 25, 30, 30),
  ...range(5).map((i) => t(30, 100 + i * 45, i % 2 ? 90 : 120)),
  r(220, 0, 780, 60),
  t(245, 30, 140, 6),
  ...range(3).map((i) => r(220 + i * 265, 90, 245, 110) + t(240 + i * 265, 120, 80) + t(240 + i * 265, 165, 130, 14)),
  r(220, 230, 500, 390),
  t(245, 260, 120, 6),
  `<path d="${[0.7, 0.55, 0.62, 0.38, 0.45, 0.22, 0.3, 0.12].map((v, i) => `${i ? "L" : "M"}${245 + (450 * i) / 7} ${300 + 280 * v}`).join("")}"${acc(true)} />`,
  r(750, 230, 250, 390),
  ...range(6).map((i) => t(770, 270 + i * 55, i % 3 === 1 ? 130 : 180)),
]);

const landing = svg([
  r(0, 0, 1000, 75),
  r(25, 20, 35, 35),
  t(75, 37.5, 110, 6),
  t(660, 37.5, 70), t(760, 37.5, 70), t(860, 37.5, 90),
  t(30, 160, 500, 16),
  t(30, 205, 380, 16),
  t(30, 255, 520), t(30, 280, 400),
  r(30, 315, 130, 42, true),
  img(640, 120, 330, 240),
  ...range(3).map((i) => r(i * 345, 410, 310, 200) + img(i * 345 + 20, 425, 270, 90) + t(i * 345 + 20, 545, 200, 6) + t(i * 345 + 20, 575, 130)),
]);

const form = svg([
  r(300, 20, 400, 580, false, 14),
  t(340, 80, 180, 14),
  t(340, 112, 260),
  ...range(3).map((i) => t(340, 165 + i * 95, 90) + r(340, 180 + i * 95, 320, 48)),
  r(340, 465, 22, 22, false, 4),
  t(378, 476, 200),
  r(340, 520, 320, 52, true),
]);

const chat = svg([
  r(0, 0, 250, 620),
  ...range(6).map((i) => c(42, 50 + i * 95, 18) + t(76, 42 + i * 95, 120, 5) + t(76, 62 + i * 95, 90)),
  r(280, 0, 720, 60),
  t(305, 30, 160, 6),
  r(305, 95, 330, 54, false, 18),
  r(560, 175, 410, 54, true, 18),
  r(305, 255, 260, 54, false, 18),
  r(305, 325, 380, 84, false, 18),
  r(650, 435, 320, 54, true, 18),
  r(305, 545, 610, 52, false, 26),
  c(945, 571, 22, true),
]);

const kanban = svg(
  range(3).map((col) => {
    const x = 20 + col * 330;
    const cards = [3, 2, 4][col];
    return r(x, 20, 300, 580, false, 12) + t(x + 22, 52, 110, 6) +
      range(cards).map((k) => r(x + 16, 80 + k * 125, 268, 108, false, 8) + t(x + 36, 112 + k * 125, 170, 5, col === 1 && k === 0) + t(x + 36, 140 + k * 125, 120) + c(x + 254, 162 + k * 125, 10)).join("");
  }),
);

const calculator = svg([
  r(350, 15, 300, 590, false, 22),
  r(372, 38, 256, 110, false, 12),
  t(470, 112, 135, 18),
  t(545, 70, 60),
  ...range(5).flatMap((row) => range(4).map((col) => c(405 + col * 63, 195 + row * 88, 25, col === 3))),
]);

/** What the idle pane shows, each with the words under it. */
export const UIS = [
  { name: "A dashboard", svg: dashboard },
  { name: "A sign-up form", svg: form },
  { name: "A chat", svg: chat },
  { name: "A landing page", svg: landing },
  { name: "A kanban board", svg: kanban },
  { name: "A calculator", svg: calculator },
];

// --- a phone app's screens, 1000 × 1400 ---------------------------------------------------
const MH = 1400;
/** The tab bar along the bottom, one tab lit. */
const tabs = (n: number, lit: number) => `<path d="M0 1270H1000" />` + range(n).map((i) => c(((i + 0.5) * 1000) / n, 1335, 24, i === lit)).join("");

const habits = svg([
  t(60, 80, 360, 16), t(60, 130, 240),
  ...range(4).map((i) => r(40, 180 + i * 165, 920, 135, false, 24) + c(125, 247 + i * 165, 38, i < 2) + t(200, 230 + i * 165, 340, 6) + t(200, 270 + i * 165, 200) + t(800, 247 + i * 165, 100, 6)),
  t(60, 890, 200, 6),
  ...range(2).flatMap((row) => range(7).map((k) => c(110 + k * 130, 970 + row * 110, 32, row === 1 && k < 4))),
  tabs(3, 0),
], MH);

const workout = svg([
  t(60, 80, 420, 16), t(60, 130, 260),
  r(40, 180, 920, 400, false, 28), t(90, 240, 300, 8),
  ...range(3).map((i) => t(90, 328 + i * 80, 70) + r(240, 300 + i * 80, 220, 56, false, 14) + r(500, 300 + i * 80, 220, 56, false, 14) + c(840, 328 + i * 80, 26, i === 0)),
  c(500, 800, 160), `<path d="M500 640A160 160 0 0 1 660 800"${acc(true)} />`, t(420, 800, 160, 18),
  r(60, 1060, 880, 110, true, 55),
  tabs(3, 1),
], MH);

const flashcards = svg([
  t(60, 80, 300, 16), r(60, 130, 880, 20, false, 10), t(72, 140, 360, 8, true),
  r(110, 260, 780, 760, false, 40),
  r(70, 220, 860, 760, true, 40),
  t(250, 560, 500, 16), t(320, 620, 360),
  c(300, 1150, 80), `<path d="M272 1122L328 1178M328 1122L272 1178" />`,
  c(700, 1150, 80, true), `<path d="M664 1150l24 26l48 -52"${acc(true)} />`,
], MH);

const player = svg([
  img(140, 100, 720, 720),
  t(140, 900, 420, 14), t(140, 950, 260),
  t(140, 1040, 720, 4), t(140, 1040, 300, 8, true), c(440, 1040, 16, true),
  t(140, 1085, 60), t(800, 1085, 60),
  c(290, 1210, 40), c(500, 1210, 85, true), c(710, 1210, 40),
], MH);

const feed = svg([
  t(60, 80, 260, 16), c(900, 80, 34),
  c(100, 180, 40), t(165, 168, 220, 6), t(165, 198, 140),
  img(40, 250, 920, 700),
  c(100, 1010, 30, true), c(190, 1010, 30), c(280, 1010, 30),
  t(60, 1090, 520), t(60, 1135, 360),
  tabs(4, 0),
], MH);

/** What the idle pane shows for a phone app, on the device's screen. */
export const MOBILE_UIS = [
  { name: "A habit tracker", svg: habits },
  { name: "A workout log", svg: workout },
  { name: "Flashcards", svg: flashcards },
  { name: "A music player", svg: player },
  { name: "A photo feed", svg: feed },
];

/** The idle examples a project shows: a phone app's for Expo, the web's for the rest. */
export type UiSet = "web" | "mobile";
export const UI_SETS: Record<UiSet, { aspect: number; uis: { name: string; svg: string }[] }> = {
  web: { aspect: ASPECT, uis: UIS },
  mobile: { aspect: MH / 1000, uis: MOBILE_UIS },
};
export const uiSetOf = (kind?: string): UiSet => (kind === "expo" ? "mobile" : "web");

/** A source file's lines, by indent and token widths (in characters). */
const LINES: [number, number[]][] = [
  [0, [6, 4, 2, 9]], [0, [6, 12, 4, 7]], [0, []], [0, [6, 7, 8, 3]], [1, [5, 7, 3, 9]],
  [1, [5, 10, 3]], [2, [4, 6, 2, 11]], [2, [2]], [1, [6, 3, 1]], [2, [4, 9, 6]],
  [3, [5, 12, 4]], [3, [9, 6]], [2, [3]], [1, [2]], [0, [1]], [0, []],
];
export const CODE_LINES = LINES.length;
/** Where the code sits in the box: the file's name above it, then the lines. */
export const CODE = { top: 118, step: 31, left: 70, char: 13.5, bar: 12, nameY: 50 };

/** The columns a line holds in the box (the rest runs off its edge, as in an editor that doesn't wrap). */
const COLS = Math.floor((1000 - CODE.left - 24) / CODE.char);
/** Words that take the accent, as an editor colours keywords. */
const KEYWORDS = new Set(["import", "export", "from", "default", "const", "let", "var", "function", "return", "if", "else", "for", "while", "async", "await", "class", "new", "type", "interface", "extends", "true", "false", "null", "undefined", "@import", "@tailwind", "@theme", "@layer", "@media", "<?php", "def", "fn", "pub", "use"]);

/** Bars for real lines of text: one per word, at its own column, as wide as it is. */
function realTokens(rows: string[]): [number, number, number, boolean][][] {
  return rows.map((text) => {
    const line = text.replace(/\t/g, "  ");
    return [...line.matchAll(/\S+/g)].filter((m) => m.index < COLS).map((m) => {
      const w = Math.min(m[0].length, COLS - m.index);
      return [m.index, w, 0, KEYWORDS.has(m[0].replace(/[({:;,]+$/, "")) || /^["'`]/.test(m[0])] as [number, number, number, boolean];
    });
  });
}

/**
 * A file's worth of code bars: the SVG, each token's extent, and each line's for the caret. With
 * `rows`, the bars are those lines' words; without, a made-up file (variant: which one; the widths
 * shift a little).
 */
export function code(variant: number, rows?: string[]) {
  const lines: { y: number; x0: number; x1: number }[] = [];
  const tokens: { line: number; y: number; x0: number; x1: number; accent: boolean }[] = [];
  const rects: string[] = [];
  const toks: [number, number, number, boolean][][] = rows
    ? realTokens(rows.slice(0, CODE_LINES))
    : LINES.map(([indent, ws], i) => {
        let col = indent * 4;
        return ws.map((w0, j) => {
          const w = Math.max(1, w0 + (((i * 7 + j * 3 + variant * 5) % 5) - 2));
          // Keywords and strings: the accent.
          const accent = (j === 0 && (i + variant) % 3 === 0) || (w > 8 && (i + j + variant) % 4 === 0);
          const t: [number, number, number, boolean] = [col, w, j, accent];
          col += w + 1;
          return t;
        });
      });
  toks.forEach((line, i) => {
    const y = CODE.top + i * CODE.step;
    for (const [col, w, , accent] of line) {
      const x = CODE.left + col * CODE.char;
      rects.push(`<rect x="${x}" y="${y - CODE.bar / 2}" width="${w * CODE.char}" height="${CODE.bar}" rx="${CODE.bar / 2}"${acc(accent)} />`);
      tokens.push({ line: i, y, x0: x, x1: x + w * CODE.char, accent });
    }
    const first = line[0], last = line.at(-1);
    lines.push({ y, x0: CODE.left + (first ? first[0] : 0) * CODE.char, x1: last ? CODE.left + (last[0] + last[1]) * CODE.char : CODE.left });
  });
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 620" fill="currentColor" stroke="none">${rects.join("")}</svg>`, lines, tokens };
}

/** Files to name while the agent's activity hasn't said which one it is in. */
export const FILES = ["app/page.jsx", "app/layout.jsx", "app/globals.css", "app/components/Header.jsx", "app/lib/data.js"];
