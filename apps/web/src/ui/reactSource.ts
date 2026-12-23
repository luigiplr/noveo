// Where a React element is written, for the element picker (inspect.ts) and comment pins
// (src/comments/pageSource.ts). bippy (MIT, by Aiden Bai) does the reading and mapping, with two
// gaps filled here for an app that runs in the preview's iframe:
// - getSource checks `_debugStack instanceof Error`, and the iframe has its own Error, so it never
//   reads React 19's stacks from out here. The stack's text is parsed and mapped here instead.
// - Vite's maps name a source relative to its module ("App.jsx" for /preview/src/App.jsx).
import type { Fiber } from "bippy";
import { getSource, parseStack, symbolicateStack } from "bippy/source";

export type ReactSource = { fileName: string; lineNumber?: number; columnNumber?: number };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** React ends the app's part of a stack here (its own render loop follows). */
const STACK_END = /^.*react[-_]stack[-_]bottom[-_]frame/m;
const HAS_ROOT = /^\/|:\//;

/** A map's source, as a path in the project where the module's address tells it. */
function sourcePath(source: string, module: string): string {
  if (HAS_ROOT.test(source)) return source;
  const from = /\/preview\/(.*)$/.exec(module.replace(/[?#].*$/, ""))?.[1];
  return from === undefined ? source : new URL(source, `http://app/${from}`).pathname.slice(1);
}

/** The JSX call that made the element: the first frame after React's own jsx(). */
function jsxFrame(fiber: Fiber) {
  const stack = (fiber as { _debugStack?: { stack?: unknown } | null })._debugStack?.stack;
  if (typeof stack !== "string") return null;
  const end = stack.search(STACK_END);
  return parseStack(end < 0 ? stack : stack.slice(0, end)).slice(1).find((f) => f.fileName) ?? null;
}

export async function reactSource(fiber: Fiber, fetchIn: Fetch): Promise<ReactSource | null> {
  try {
    const frame = jsxFrame(fiber);
    if (frame?.fileName) {
      const [at] = await symbolicateStack([frame], true, fetchIn);
      if (at?.isSymbolicated && at.fileName) return { fileName: sourcePath(at.fileName, frame.fileName), lineNumber: at.lineNumber, columnNumber: at.columnNumber };
    }
    const s = await getSource(fiber, true, fetchIn);
    return s?.fileName ? { fileName: s.fileName, lineNumber: s.lineNumber, columnNumber: s.columnNumber } : null;
  } catch {
    return null;
  }
}
