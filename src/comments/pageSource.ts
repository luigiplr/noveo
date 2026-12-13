// The source behind an element a pin is placed on: its component and file:line, read with bippy
// (MIT, by Aiden Bai) from React's fiber and the page's source maps, the way the element picker
// does (src/ui/inspect.ts). Kept apart from the picker so the two can change on their own.
// Loaded only when comment mode first places a pin.
import { getDisplayName, getFiberFromHostInstance, isCompositeFiber, type Fiber } from "bippy";
import { getSource } from "bippy/source";
import { appPath } from "@/ui/selection";

/** Next.js's and React's own wrappers: not what a person means by "this component". */
const INTERNAL = /^(Inner|Outer)LayoutRouter$|^RenderFromTemplateContext$|ScrollAndFocusHandler$|Boundary(Handler)?$|^HTTPAccessFallback|^(App)?Router$|^HotReload$|^ServerRoot$|^Root$|^AppDevOverlay|^ReactDevOverlay|^Head(Manager)?$|^Segment|Provider$|^Suspense$|^Fragment$|^StrictMode$|^ClientPageRoot$|^ClientSegmentRoot$|^MetadataBoundary|^ViewportBoundary|^OutletBoundary|^__next|^PathnameContextProviderAdapter$|^Inner$|^App$/;
const VENDOR = /node_modules|next\/dist|\.next\//;

function componentOf(fiber: Fiber | null): string | undefined {
  const owner = (fiber as { _debugOwner?: { name?: unknown; type?: unknown } } | null)?._debugOwner;
  const named = typeof owner?.name === "string" ? owner.name : owner?.type ? getDisplayName(owner.type) : null;
  if (named && !INTERNAL.test(named)) return named;
  for (let f = fiber?.return ?? null, i = 0; f && i < 80; f = f.return, i++) {
    if (!isCompositeFiber(f)) continue;
    const n = getDisplayName(f.type);
    if (n && !INTERNAL.test(n)) return n;
  }
  return undefined;
}

/** The element's component and app source location, as far as the page tells. */
export async function sourceOfElement(el: Element): Promise<{ file?: string; line?: number; col?: number; component?: string }> {
  const win = el.ownerDocument.defaultView;
  const fiber = getFiberFromHostInstance(el) as Fiber | null;
  const component = componentOf(fiber);
  // The page's own fetch: its maps are same-origin, behind the preview's Service Worker.
  const fetchIn = (u: string, i?: RequestInit) => (win ?? window).fetch(u, i);
  for (let f = fiber, i = 0; f && i < 6; f = f.return, i++) {
    const s = await getSource(f, true, fetchIn).catch(() => null);
    if (s?.fileName && !VENDOR.test(s.fileName)) {
      return { file: appPath(s.fileName), ...(s.lineNumber ? { line: s.lineNumber } : {}), ...(s.columnNumber ? { col: s.columnNumber } : {}), ...(component ? { component } : {}) };
    }
  }
  return component ? { component } : {};
}
