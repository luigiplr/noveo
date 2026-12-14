// The empty chat's examples: a card each, with a small dotted sketch of the app, so they read as
// things to start from rather than tags. A click puts the full prompt in the composer to edit.
// Web stacks share one set; a mobile app (Expo) and WordPress code each get examples of their own.
import { useAui } from "@assistant-ui/react";

type Example = { label: string; blurb: string; prompt: string; sketch: React.ReactNode };

/** Dotted strokes, like the preview's idle scene; the accent marks the one part that matters. */
const dots = { fill: "none", strokeWidth: 1.4, strokeLinecap: "round", strokeDasharray: "0.4 3.4" } as const;

const WEB: Example[] = [
  {
    label: "Pomodoro timer",
    blurb: "Progress ring and a session log",
    prompt: "A pomodoro timer with a big circular progress ring and a log of finished sessions.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <circle cx="66" cy="42" r="26" />
          <path d="M54 42h24M116 24h26M116 34h26M116 44h18" />
        </g>
        <path {...dots} strokeWidth={2} className="stroke-agent" d="M66 16a26 26 0 0 1 24 36" />
      </>
    ),
  },
  {
    label: "Tip calculator",
    blurb: "Split slider and a receipt",
    prompt: "A tip calculator with a split-the-bill slider and a receipt-style summary.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="48" y="10" width="64" height="66" rx="6" />
          <path d="M58 24h30M58 34h44M58 56h44M58 66h24" />
        </g>
        <g {...dots} className="stroke-agent">
          <path strokeWidth={2} d="M58 45h44" />
          <circle cx="82" cy="45" r="3.5" strokeDasharray="0.4 2.4" />
        </g>
      </>
    ),
  },
  {
    label: "Kanban board",
    blurb: "Three columns, drag and drop",
    prompt: "A kanban board with three columns, drag and drop, saved to localStorage.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="14" y="10" width="40" height="64" rx="4" />
          <rect x="60" y="10" width="40" height="64" rx="4" />
          <rect x="106" y="10" width="40" height="64" rx="4" />
          <rect x="19" y="20" width="30" height="14" rx="2" />
          <rect x="19" y="38" width="30" height="14" rx="2" />
          <rect x="111" y="20" width="30" height="14" rx="2" />
        </g>
        <rect {...dots} strokeWidth={1.6} className="stroke-agent" x="65" y="20" width="30" height="14" rx="2" />
      </>
    ),
  },
];

/** A row of dotted day or habit marks, for the sketches below. */
const marks = (xs: number[], y: number, r = 2.5) => xs.map((x) => <circle key={`${x},${y}`} cx={x} cy={y} r={r} />);

const MOBILE: Example[] = [
  {
    label: "Habit tracker",
    blurb: "Daily check-offs and streaks",
    prompt: "A habit tracker app with a daily checklist, a streak count for each habit and a week grid, saved on the device.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="56" y="6" width="48" height="72" rx="7" />
          <path d="M64 18h22" />
          {marks([66, 76, 86, 96], 34)}
          {marks([66, 76, 86, 96], 46)}
        </g>
        <g {...dots} strokeWidth={2} className="stroke-agent">{marks([66, 76, 86], 58)}</g>
      </>
    ),
  },
  {
    label: "Workout log",
    blurb: "Sets, reps and a rest timer",
    prompt: "A workout log app: add exercises with sets and reps, see past workouts, and run a rest timer between sets.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="56" y="6" width="48" height="72" rx="7" />
          <path d="M64 18h22M64 30h32M64 38h24M64 46h28" />
          <circle cx="80" cy="63" r="8" />
        </g>
        <path {...dots} strokeWidth={2} className="stroke-agent" d="M80 55a8 8 0 0 1 8 8" />
      </>
    ),
  },
  {
    label: "Flashcards",
    blurb: "Swipe through a deck",
    prompt: "A flashcards app: make decks, flip a card to see the answer, and swipe right or left for knew it or didn't.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="44" y="16" width="60" height="54" rx="5" />
        </g>
        <g {...dots} className="stroke-agent" transform="rotate(6 86 42)">
          <rect strokeWidth={1.8} x="56" y="12" width="60" height="58" rx="5" />
          <path d="M70 38h32" />
        </g>
      </>
    ),
  },
];

const WORDPRESS: Example[] = [
  {
    label: "Contact form",
    blurb: "A form block and its entries",
    prompt: "A plugin with a contact form block that emails the site admin and lists submissions on an admin page.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="40" y="8" width="80" height="11" rx="2" />
          <rect x="40" y="25" width="80" height="11" rx="2" />
          <rect x="40" y="42" width="80" height="20" rx="2" />
        </g>
        <rect {...dots} strokeWidth={2} className="stroke-agent" x="40" y="68" width="30" height="10" rx="2" />
      </>
    ),
  },
  {
    label: "Cafe theme",
    blurb: "Menu, hours and a hero",
    prompt: "A warm block theme for a small cafe, with a hero image, a menu page with prices and opening hours in the footer.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="30" y="8" width="100" height="70" rx="4" />
          <path d="M38 18h18M102 18h20M38 58h40M110 58h12M38 67h32M110 67h12" />
        </g>
        <rect {...dots} strokeWidth={2} className="stroke-agent" x="38" y="26" width="84" height="22" rx="2" />
      </>
    ),
  },
  {
    label: "Events",
    blurb: "Event posts and a calendar",
    prompt: "A plugin that adds an Event post type with a date and place, and a block that shows upcoming events.",
    sketch: (
      <>
        <g {...dots} className="stroke-muted-foreground/60">
          <rect x="40" y="8" width="80" height="70" rx="4" />
          <path d="M40 22h80" />
          {marks([52, 66, 80, 94, 108], 34, 1.5)}
          {marks([52, 66, 94, 108], 48, 1.5)}
          {marks([52, 66, 80, 94, 108], 62, 1.5)}
        </g>
        <circle {...dots} strokeWidth={2} className="stroke-agent" cx="80" cy="48" r="6" />
      </>
    ),
  },
];

const examplesFor = (kind?: string) => kind === "wordpress" ? WORDPRESS : kind === "expo" ? MOBILE : WEB;

export function ExampleCards({ kind }: { kind?: string }) {
  const aui = useAui();
  return (
    <>
      <div className="mt-5 text-2xs font-medium tracking-wider text-muted-foreground uppercase">Try an example</div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {examplesFor(kind).map((ex) => (
          <button
            key={ex.label}
            type="button"
            onClick={() => {
              aui.composer().setText(ex.prompt);
              document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
            }}
            className="group flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-1.5 text-left transition-colors hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            <svg viewBox="0 0 160 84" aria-hidden="true" className="h-16 w-full rounded-md bg-surface transition-opacity group-hover:opacity-100 sm:opacity-80">
              {ex.sketch}
            </svg>
            <span className="flex min-w-0 flex-col gap-0.5 px-1 pb-1">
              <span className="truncate text-ui font-medium">{ex.label}</span>
              <span className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{ex.blurb}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
