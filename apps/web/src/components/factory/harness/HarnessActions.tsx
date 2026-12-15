// The left pane header's controls while a CLI is the harness: what it runs on (a dot and the
// route, named in full in its tooltip) and Restart. The harness itself is swapped from the
// first tab's chevron (HarnessPicker). In the header so the terminal below runs edge to edge.
import RotateCw from "lucide-react/icons/rotate-cw";
import SquareTerminal from "lucide-react/icons/square-terminal";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { CLIS, type CliId } from "@/harness/catalog";
import { restartCli, showHarness } from "@/harness/state";
import { routeFor } from "@/harness/launch";

export function HarnessActions({ id }: { id: CliId }) {
  useFactory((f) => f.settings); // a key added in Settings shows at once
  const route = routeFor(id);
  return (
    <div className="flex min-w-0 shrink items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex h-7 min-w-0 items-center gap-1.5 px-1.5 text-xs text-muted-foreground">
            <StatusDot tone={route ? "ok" : "warn"} />
            <span className="max-w-36 truncate">{route ? route.label.replace(/^your /, "") : "Not connected"}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{route ? `${CLIS[id].name} runs on ${route.label}` : `${CLIS[id].name} has no key or gateway yet`}</TooltipContent>
      </Tooltip>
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
