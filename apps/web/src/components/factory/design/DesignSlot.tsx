// Where the design panel goes in the preview pane. The panel, and the parser behind it, load only
// once the picker is on.
import { lazy, Suspense } from "react";
import { usePick } from "@/ui/selection";

const DesignPanel = lazy(() => import("./DesignPanel"));

export function DesignSlot() {
  const { picking } = usePick();
  if (!picking) return null;
  return <Suspense fallback={null}><DesignPanel /></Suspense>;
}
