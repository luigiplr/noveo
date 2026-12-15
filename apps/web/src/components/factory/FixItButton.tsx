// "Fix it" on the preview's error states: sends the agent the error, the end of next dev's log
// and the route in one message (src/ui/fixPrompt.ts). Off while a turn runs.
import Wrench from "lucide-react/icons/wrench";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { nextLog } from "@/linux";
import { getState, send, useFactory } from "@/ui/factory";
import { fixMessage } from "@/ui/fixPrompt";

async function fixIt(error: string) {
  const s = getState();
  if (s.busy) return;
  const log = s.turboReady ? await nextLog().catch(() => null) : null;
  const m = fixMessage({ error, log, route: s.route });
  const why = await send(m.text, [], m.files);
  if (why) toast.error(why);
}

export function FixItButton({ error }: { error: string }) {
  const busy = useFactory((s) => s.busy);
  return (
    <Button size="sm" disabled={busy} onClick={() => void fixIt(error)}>
      <Wrench className="size-3.5" /> Fix it
    </Button>
  );
}
