// The Linux tab's tmux ways: its keys (the ⌘ shortcuts and Ctrl-b, the prefix), the actions
// they take, and tmux's green for the status line and the active pane.

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
// Keys the browser lets a page have (it keeps ⌘T, ⌘W and ⌘N). Option-arrows stay with the
// shell (word moves), so moving between panes takes ⌥⌘ arrows, as in iTerm.
export const KEYS = mac
  ? { add: "⌃⇧`", right: "⌘D", down: "⌘⇧D", close: "⌃⇧W", clear: "⌘K", copy: "⌘C", paste: "⌘V" }
  : { add: "Ctrl+Shift+`", right: "Ctrl+Shift+D", down: "Ctrl+Shift+E", close: "Alt+Shift+W", clear: "Ctrl+Shift+K", copy: "", paste: "" };
export type Action = "add" | "right" | "down" | "dev" | "close" | "clear" | "zoom";
export type Arrow = "left" | "right" | "up" | "down";
export function keyAction(e: KeyboardEvent): Action | `focus-${Arrow}` | null {
  const k = e.key.toLowerCase();
  if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && e.code === "Backquote") return "add";
  if (mac) {
    if (e.metaKey && !e.ctrlKey && !e.altKey && k === "d") return e.shiftKey ? "down" : "right";
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === "k") return "clear";
    if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && k === "w") return "close";
    if (e.metaKey && e.altKey && !e.ctrlKey && k.startsWith("arrow")) return `focus-${k.slice(5) as Arrow}`;
  } else {
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "d") return "right";
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "e") return "down";
    if (e.ctrlKey && e.shiftKey && !e.altKey && k === "k") return "clear";
    if (e.altKey && e.shiftKey && !e.ctrlKey && k === "w") return "close";
    if (e.ctrlKey && e.altKey && !e.shiftKey && k.startsWith("arrow")) return `focus-${k.slice(5) as Arrow}`;
  }
  return null;
}
export const isPrefix = (e: KeyboardEvent) => e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b";
/** What the status line shows instead of the windows: a y/n question or the rename prompt, as tmux does. */
export type Prompt = { kind: "confirm"; text: string; yes: () => void } | { kind: "rename"; tabId: string };

// tmux's green, softened for the app: one hue for the bar, the current window and the active
// pane's border, in light and dark.
export const TMUX = {
  bar: "bg-tmux-bar text-tmux-bar-text",
  on: "bg-tmux text-tmux-on",
  hover: "hover:bg-tmux/10 active:bg-tmux/18 dark:hover:bg-tmux/12 dark:active:bg-tmux/20",
  focus: "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tmux",
  border: "border-tmux-border",
};
