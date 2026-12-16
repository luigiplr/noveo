// The workspace's layout, by request: an agent (set_layout, src/outsideAgents/moreTools.ts) or
// anything else on the page asks with requestLayout, and App.tsx, which owns the panes, applies
// what it can and answers with how things now stand. The browser's own full screen and pop-out
// windows need the person's click, so they aren't here: the closest an agent gets is the right
// pane taking the whole window.

/** How big the right pane (the preview, the terminal, the editor) is. */
export type RightSize = "full" | "large" | "even" | "small" | "hidden";
export type LayoutRequest = {
  right?: RightSize;
  /** The right pane's tab. */
  tab?: "preview" | "terminal" | "editor";
  /** The left pane's tab. */
  left?: "chat" | "terminal";
};
export type LayoutNow = { right: RightSize | "custom"; rightPercent: number; tab: string; left: string; phone: boolean };

/** The right pane's share of the width for each size that splits the window, inside the panes'
 * own limits (App.tsx: the left keeps 26%, the right 30%). */
export const RIGHT_PERCENT: Record<"large" | "even" | "small", number> = { large: 72, even: 60, small: 35 };

const LAYOUT_EVENT = "noveo:layout";
type Detail = { request: LayoutRequest; reply: (now: Promise<LayoutNow>) => void };

/** Asks App.tsx for a layout; resolves with the layout after it, or null with no workspace open. */
export function requestLayout(request: LayoutRequest): Promise<LayoutNow | null> {
  return new Promise((resolve) => {
    let answered = false;
    const reply = (now: Promise<LayoutNow>) => { answered = true; void now.then(resolve, () => resolve(null)); };
    window.dispatchEvent(new CustomEvent<Detail>(LAYOUT_EVENT, { detail: { request, reply } }));
    // App answers within its handler; nothing listening means no workspace.
    if (!answered) setTimeout(() => { if (!answered) resolve(null); }, 0);
  });
}

/** For App.tsx: listens for requests. `apply` makes the change and returns the layout after it. */
export function onLayoutRequest(apply: (request: LayoutRequest) => Promise<LayoutNow>): () => void {
  const handler = (e: Event) => {
    const { request, reply } = (e as CustomEvent<Detail>).detail;
    reply(apply(request));
  };
  window.addEventListener(LAYOUT_EVENT, handler);
  return () => window.removeEventListener(LAYOUT_EVENT, handler);
}

/** The size that matches the right pane's share of the width, or custom. */
export function sizeOf(max: "left" | "right" | null, rightPercent: number): RightSize | "custom" {
  if (max === "right") return "full";
  if (max === "left") return "hidden";
  const hit = (Object.entries(RIGHT_PERCENT) as ["large" | "even" | "small", number][]).find(([, p]) => Math.abs(p - rightPercent) < 3);
  return hit ? hit[0] : "custom";
}
