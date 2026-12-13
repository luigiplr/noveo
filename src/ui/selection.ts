// Visual edit's state: whether the preview's element picker is on (src/ui/inspect.ts does the
// picking), and the element picked. The composer shows the pick as a chip; the next message
// carries it (factory.ts send), and the agent's get_selection reads the latest one.
import { useSyncExternalStore } from "react";
import type { PromptImage } from "./factory";

export type Picked = {
  /** App-relative source file of the element's JSX, when the source maps say. */
  file?: string;
  line?: number;
  col?: number;
  /** The nearest component, and the ones around it (inner first). */
  component?: string;
  owners: string[];
  /** e.g. button.rounded-md "Save changes" */
  tag: string;
  /** A CSS path from the body, short. */
  path: string;
  text: string;
  html: string;
  route: string;
  /** A small crop of the element (JPEG). */
  image?: PromptImage;
};

let picking = false;
/** The pick in the composer, until it is sent or removed. */
let current: Picked | null = null;
/** The newest pick, sent or not (get_selection). */
let last: Picked | null = null;
let rev = 0;
const listeners = new Set<() => void>();
const emit = () => { rev++; for (const l of listeners) l(); };
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const isPicking = () => picking;
export function setPicking(on: boolean) { if (picking !== on) { picking = on; emit(); } }
export const currentPick = () => current;
export const lastPick = () => last;
export function setPick(p: Picked | null) { current = p; if (p) last = p; emit(); }
export const onPickChange = subscribe;

/** The pick going out with a message: it leaves the composer (get_selection still has it). */
export function takePick(): Picked | null {
  const p = current;
  if (p) { current = null; emit(); }
  return p;
}

export function usePick() {
  useSyncExternalStore(subscribe, () => rev);
  return { picking, current };
}

/** Where it is, in a few words: "Hero · app/page.jsx:12". */
export function pickLabel(p: Picked): string {
  const at = p.file ? `${p.file}${p.line ? `:${p.line}` : ""}` : p.tag;
  return p.component ? `${p.component} · ${at}` : at;
}

const outer = (p: Picked) => p.owners.filter((o) => o !== p.component).slice(0, 3);

/** What the model reads about the pick. */
export function describePick(p: Picked): string {
  return [
    "The user selected this element in the preview; their message is about it.",
    `Source: ${p.file ? `${p.file}${p.line ? `:${p.line}${p.col ? `:${p.col}` : ""}` : ""}` : "unknown (search for its text or classes)"}`,
    p.component ? `Component: ${p.component}${outer(p).length ? ` (inside ${outer(p).join(" < ")})` : ""}` : "",
    `Route: ${p.route}`,
    `Element: ${p.tag}`,
    `Path: ${p.path}`,
    p.text ? `Text: ${p.text}` : "",
    `HTML: ${p.html}`,
  ].filter(Boolean).join("\n");
}

/** "turbopack:///[project]/app/page.jsx", "pod:/app/page.jsx" and the like, as "app/page.jsx". */
export function appPath(file: string): string {
  return file
    .replace(/^[a-z][\w+.-]*:\/*/i, "")
    .replace(/^.*\[project\]\//, "")
    .replace(/^(\.\.?\/)+/, "")
    .replace(/^\/?home\/user\/app\//, "")
    .replace(/^\/+/, "")
    .replace(/[?#].*$/, "");
}
