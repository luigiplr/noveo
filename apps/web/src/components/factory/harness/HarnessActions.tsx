// The left pane header's controls while a CLI is the harness: its native terminal and Restart.
// (With nothing to run on, the pane itself says so: HarnessPane.) The harness itself is swapped from the
// first tab's chevron (HarnessPicker). In the header so the terminal below runs edge to edge.
import RotateCw from "lucide-react/icons/rotate-cw";
import SquareTerminal from "lucide-react/icons/square-terminal";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CLIS, type CliId } from "@/harness/catalog";
import { restartCli, showHarness } from "@/harness/state";

export function HarnessActions({ id }: { id: CliId }) {
  return (
    <div className="flex min-w-0 shrink items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="size-7 text-muted-foreground" aria-label={`Open ${CLIS[id].name} terminal`} onClick={showHarness}><SquareTerminal className="size-3.5" /></Button>
        </TooltipTrigger>
        <TooltipContent>Open the native terminal</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="size-7 text-muted-foreground" aria-label={`Restart ${CLIS[id].name}`} onClick={restartCli}><RotateCw className="size-3.5" /></Button>
        </TooltipTrigger>
        <TooltipContent>Restart {CLIS[id].name}</TooltipContent>
      </Tooltip>
    </div>
  );
}
