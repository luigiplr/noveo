// The left pane header's controls while a CLI is the harness: the harness dropdown (the same
// list as the composer's, to swap to any other) and Restart. In the header so the terminal
// below runs edge to edge.
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OPEN_SETTINGS_EVENT } from "@/backend/command";
import { CLIS, type CliId } from "@/harness/catalog";
import { restartCli } from "@/harness/state";
import { HarnessPicker } from "./HarnessMenu";

const openSettings = () => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: {} }));

export function HarnessActions({ id }: { id: CliId }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <HarnessPicker place="header" onOpenSettings={openSettings} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="size-7 text-muted-foreground" aria-label={`Restart ${CLIS[id].name}`} onClick={restartCli}><RotateCw className="size-3.5" /></Button>
        </TooltipTrigger>
        <TooltipContent>Restart {CLIS[id].name}</TooltipContent>
      </Tooltip>
    </div>
  );
}
