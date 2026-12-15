// Above the composer: what stopped a CLI's download, with Try again. While it runs, its progress
// shows on the harness button and in its menu (HarnessMenu), which lists it as ready when done.
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { CLIS } from "@/harness/catalog";
import { setHarnessState, useHarnessState } from "@/harness/state";
import { installCli } from "@/harness/install";

const pill = "mb-2 flex w-fit max-w-full items-center gap-2.5 rounded-full border bg-background py-1 pr-1 pl-2.5 text-xs shadow-xs";

export function HarnessDownload() {
  const s = useHarnessState();
  if (s.error) {
    const id = s.error.id;
    return (
      <div role="alert" className={pill}>
        <StatusDot tone="error" />
        <span className="min-w-0 truncate"><span className="font-medium">{CLIS[id].name} didn’t download.</span> <span className="text-muted-foreground">{s.error.text}</span></span>
        <Button size="xs" variant="ghost" className="rounded-full" onClick={() => void installCli(id)}>Try again</Button>
        <Button size="icon-xs" variant="ghost" className="rounded-full text-muted-foreground" aria-label="Dismiss" onClick={() => setHarnessState({ error: null })}><X /></Button>
      </div>
    );
  }
  return null;
}
