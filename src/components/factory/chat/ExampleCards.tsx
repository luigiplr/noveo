// The empty chat's examples: a card each, with a small dotted sketch of the app, so they read as
// things to start from rather than tags. A click puts the full prompt in the composer to edit.
import { useAui } from "@assistant-ui/react";

type Example = { label: string; blurb: string; prompt: string; sketch: React.ReactNode };

/** Dotted strokes, like the preview's idle scene; the accent marks the one part that matters. */
const dots = { fill: "none", strokeWidth: 1.4, strokeLinecap: "round", strokeDasharray: "0.4 3.4" } as const;

const EXAMPLES: Example[] = [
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

export function ExampleCards() {
  const aui = useAui();
  return (
    <>
      <div className="mt-5 text-2xs font-medium tracking-wider text-muted-foreground uppercase">Try an example</div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {EXAMPLES.map((ex) => (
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
