// The Linux tab's keys: the ⌘ shortcuts, Ctrl-b (tmux's prefix) and the actions they take.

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
/** What the tab bar shows: a y/n question in its place, or a tab's name being edited. */
export type Prompt = { kind: "confirm"; text: string; yes: () => void } | { kind: "rename"; tabId: string };

