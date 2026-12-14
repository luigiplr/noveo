// The left pane header's controls while a CLI is the harness: what it runs on (a dot, with the
// route in its tooltip), Restart, and the way back to fx. In the header so the terminal below
// runs edge to edge.
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFactory } from "@/ui/factory";
import { CLIS, type CliId } from "@/harness/catalog";
import { chooseHarness, restartCli } from "@/harness/state";
import { routeFor } from "@/harness/launch";

export function HarnessActions({ id }: { id: CliId }) {
  const projectId = useFactory((f) => f.projectId);
  useFactory((f) => f.settings);
  const route = routeFor(id);
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex h-7 max-w-44 items-center gap-1.5 px-1.5 text-xs text-muted-foreground">
            <StatusDot tone={route ? "ok" : "warn"} />
            <span className="truncate">{route ? route.label.replace(/^your /, "") : "Not connected"}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{route ? `${CLIS[id].name} runs on ${route.label}` : `${CLIS[id].name} has no key or gateway yet`}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="size-7 text-muted-foreground" aria-label={`Restart ${CLIS[id].name}`} onClick={restartCli}><RotateCw className="size-3.5" /></Button>
        </TooltipTrigger>
        <TooltipContent>Restart {CLIS[id].name}</TooltipContent>
      </Tooltip>
      <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => chooseHarness(projectId, "fx")}>Use fx</Button>
    </div>
  );
}
