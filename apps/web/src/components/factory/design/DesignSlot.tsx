// Where the design panel goes in the preview pane. The panel, and the parser behind it, load only
// once the picker is on.
import { lazy, Suspense, type RefObject } from "react";
import { usePick } from "@/ui/selection";

const DesignPanel = lazy(() => import("./DesignPanel"));

/** `row` holds the preview and the panel: wide enough, the panel docks beside the preview rather than over it. */
export function DesignSlot({ row }: { row: RefObject<HTMLElement | null> }) {
  const { picking } = usePick();
  if (!picking) return null;
  return <Suspense fallback={null}><DesignPanel row={row} /></Suspense>;
}
