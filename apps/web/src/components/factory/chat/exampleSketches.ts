// The example cards' sketches as data: dotted strokes in a 160×84 box, each with how it moves.
// ExampleCards draws them as a still SVG (reduced motion, no WebGL, and before the scene is up),
// and exampleScene.ts turns the same paths into points that act the app out. Data only, no three.

/** How a shape moves, on a loop of `period` seconds (`delay` shifts it within the loop). */
export type Anim =
  /** Drawn along its length, held, then gone: a progress ring, a line being typed. */
  | { kind: "sweep"; period: number; delay?: number }
  /** Back and forth by (dx, dy): a slider knob. */
  | { kind: "slide"; dx: number; dy: number; period: number }
  /** From one offset to the next, lifting a little on the way: a card dragged across columns. */
  | { kind: "hops"; steps: [number, number][]; period: number }
  /** Off to the right, turning, then back from behind: a flashcard swiped away. */
  | { kind: "swipe"; dx: number; period: number }
  /** Shown for part of the loop: a day checked off. */
  | { kind: "appear"; period: number; delay: number; hold: number }
  /** A soft beat: a button waiting to be pressed. */
  | { kind: "pulse"; period: number };

export type Shape = { d: string; accent?: boolean; width?: number; anim?: Anim };
export type Example = { label: string; blurb: string; prompt: string; shapes: Shape[] };

/** Path data for a rounded rectangle, starting at its top left and going clockwise. */
const rect = (x: number, y: number, w: number, h: number, r = 0) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
/** Path data for a circle, starting at its top and going clockwise. */
const circle = (cx: number, cy: number, r: number) => `M${cx} ${cy - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;
const muted = (d: string, anim?: Anim): Shape => ({ d, anim });
const accent = (d: string, anim?: Anim, width = 2): Shape => ({ d, accent: true, width, anim });

const WEB: Example[] = [
  {
    label: "Pomodoro timer",
    blurb: "Progress ring and a session log",
    prompt: "A pomodoro timer with a big circular progress ring and a log of finished sessions.",
    shapes: [
      muted(circle(66, 42, 26)),
      muted("M56 42h20", { kind: "pulse", period: 2 }),
      muted("M116 24h26", { kind: "sweep", period: 6, delay: 0.1 }),
      muted("M116 34h26", { kind: "sweep", period: 6, delay: 0.25 }),
      muted("M116 44h18", { kind: "sweep", period: 6, delay: 0.4 }),
      accent(circle(66, 42, 26), { kind: "sweep", period: 6 }),
    ],
  },
  {
    label: "Tip calculator",
    blurb: "Split slider and a receipt",
    prompt: "A tip calculator with a split-the-bill slider and a receipt-style summary.",
    shapes: [
      muted(rect(48, 10, 64, 66, 6)),
      muted("M58 24h30M58 34h44M58 56h44M58 66h24"),
      accent("M58 45h44", undefined, 1.6),
      accent(circle(80, 45, 3.5), { kind: "slide", dx: 18, dy: 0, period: 4 }),
    ],
  },
  {
    label: "Kanban board",
    blurb: "Three columns, drag and drop",
    prompt: "A kanban board with three columns, drag and drop, saved to localStorage.",
    shapes: [
      muted(rect(14, 10, 40, 64, 4)),
      muted(rect(60, 10, 40, 64, 4)),
      muted(rect(106, 10, 40, 64, 4)),
      muted(rect(19, 20, 30, 14, 2)),
      muted(rect(65, 20, 30, 14, 2)),
      muted(rect(111, 38, 30, 14, 2)),
      accent(rect(19, 38, 30, 14, 2), { kind: "hops", steps: [[0, 0], [46, 0], [92, -18]], period: 6 }, 1.6),
    ],
  },
];

/** Dotted day or habit marks, as one path. */
const marks = (xs: number[], y: number, r = 2.5) => xs.map((x) => circle(x, y, r)).join("");

const MOBILE: Example[] = [
  {
    label: "Habit tracker",
    blurb: "Daily check-offs and streaks",
    prompt: "A habit tracker app with a daily checklist, a streak count for each habit and a week grid, saved on the device.",
    shapes: [
      muted(rect(56, 6, 48, 72, 7)),
      muted("M64 18h22"),
      muted(marks([66, 76, 86, 96], 34)),
      muted(marks([66, 76, 86, 96], 46)),
      muted(marks([66, 76, 86, 96], 58)),
      ...[66, 76, 86, 96].map((x, i) => accent(circle(x, 58, 2.5), { kind: "appear", period: 5, delay: 0.1 + i * 0.15, hold: 0.85 - i * 0.15 })),
    ],
  },
  {
    label: "Workout log",
    blurb: "Sets, reps and a rest timer",
    prompt: "A workout log app: add exercises with sets and reps, see past workouts, and run a rest timer between sets.",
    shapes: [
      muted(rect(56, 6, 48, 72, 7)),
      muted("M64 18h22M64 30h32M64 38h24M64 46h28"),
      muted(circle(80, 63, 8)),
      accent(circle(80, 63, 8), { kind: "sweep", period: 5 }),
    ],
  },
  {
    label: "Flashcards",
    blurb: "Swipe through a deck",
    prompt: "A flashcards app: make decks, flip a card to see the answer, and swipe right or left for knew it or didn't.",
    shapes: [
      muted(rect(44, 16, 60, 54, 5)),
      accent(rect(52, 12, 60, 58, 5), { kind: "swipe", dx: 46, period: 4.5 }, 1.8),
      accent("M66 38h32", { kind: "swipe", dx: 46, period: 4.5 }, 1.4),
    ],
  },
];

const WORDPRESS: Example[] = [
  {
    label: "Contact form",
    blurb: "A form block and its entries",
    prompt: "A plugin with a contact form block that emails the site admin and lists submissions on an admin page.",
    shapes: [
      muted(rect(40, 8, 80, 11, 2)),
      muted(rect(40, 25, 80, 11, 2)),
      muted(rect(40, 42, 80, 20, 2)),
      muted("M45 13.5h34", { kind: "sweep", period: 6, delay: 0 }),
      muted("M45 30.5h46", { kind: "sweep", period: 6, delay: 0.15 }),
      muted("M45 48h60M45 55h40", { kind: "sweep", period: 6, delay: 0.3 }),
      accent(rect(40, 68, 30, 10, 2), { kind: "pulse", period: 2 }),
    ],
  },
  {
    label: "Cafe theme",
    blurb: "Menu, hours and a hero",
    prompt: "A warm block theme for a small cafe, with a hero image, a menu page with prices and opening hours in the footer.",
    shapes: [
      muted(rect(30, 8, 100, 70, 4)),
      muted("M38 18h18M102 18h20M38 58h40M110 58h12M38 67h32M110 67h12"),
      accent(rect(38, 26, 84, 22, 2), { kind: "sweep", period: 6 }),
    ],
  },
  {
    label: "Events",
    blurb: "Event posts and a calendar",
    prompt: "A plugin that adds an Event post type with a date and place, and a block that shows upcoming events.",
    shapes: [
      muted(rect(40, 8, 80, 70, 4)),
      muted("M40 22h80"),
      muted(marks([52, 66, 80, 94, 108], 34, 1.5)),
      muted(marks([52, 66, 94, 108], 48, 1.5)),
      muted(marks([52, 66, 80, 94, 108], 62, 1.5)),
      accent(circle(80, 48, 6), { kind: "hops", steps: [[0, 0], [28, -14], [-14, 14], [-28, -14]], period: 7 }),
    ],
  },
];

export const examplesFor = (kind?: string) => (kind === "wordpress" ? WORDPRESS : kind === "expo" ? MOBILE : WEB);
