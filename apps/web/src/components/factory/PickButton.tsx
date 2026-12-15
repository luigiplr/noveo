// Visual edit: the preview toolbar's picker toggle (the picked element's chip is PickChip.tsx,
// with the Chat, so assistant-ui stays out of the app's first chunk).
// The picker itself (src/ui/inspect.ts, with bippy) loads on the first press.
import SquareDashedMousePointer from "lucide-react/icons/square-dashed-mouse-pointer";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { usePick } from "@/ui/selection";

const picker = () => import("@/ui/inspect");

export function PickButton() {
  const { picking } = usePick();
  const ready = useFactory((s) => s.linuxReady && s.frame.loaded && s.viewing === null);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          disabled={!ready}
          className={picking ? "size-7 bg-accent text-foreground" : "size-7 text-muted-foreground hover:text-foreground"}
          onClick={() => void picker().then((m) => (picking ? m.stopPicking() : m.startPicking()))}
          aria-label="Select an element"
          aria-pressed={picking}
        >
          <SquareDashedMousePointer className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{picking ? "Stop selecting" : "Select an element"}</TooltipContent>
    </Tooltip>
  );
}
