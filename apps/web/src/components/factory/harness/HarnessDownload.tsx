// Above the composer: a CLI's background download (with Cancel), then "ready" with a button to
// switch, or what stopped it. The picker that started it can be closed meanwhile.
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { useFactory } from "@/ui/factory";
import { CLIS, mb } from "@/harness/catalog";
import { chooseHarness, setHarnessState, showHarness, useHarnessState } from "@/harness/state";
import { cancelInstall, installCli } from "@/harness/install";

const pill = "mb-2 flex w-fit max-w-full items-center gap-2.5 rounded-full border bg-background py-1 pr-1 pl-2.5 text-xs shadow-xs";

export function HarnessDownload() {
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  if (s.download) {
    const c = CLIS[s.download.id];
    const pct = Math.min(100, Math.round((s.download.bytes / s.download.total) * 100));
    return (
      <div role="status" aria-live="polite" className={pill}>
        <Ring pct={pct} />
        <span className="font-medium">Downloading {c.name}</span>
        <span className="text-muted-foreground tabular-nums">{mb(s.download.bytes)} of {mb(s.download.total)}</span>
        <Button size="xs" variant="ghost" className="rounded-full text-muted-foreground" onClick={cancelInstall}>Cancel</Button>
      </div>
    );
  }
  if (s.ready) {
    const id = s.ready;
    return (
      <div role="status" className={pill}>
        <StatusDot tone="ok" />
        <span className="font-medium">{CLIS[id].name} is ready</span>
        <Button size="xs" className="rounded-full" onClick={() => { setHarnessState({ ready: null }); chooseHarness(projectId, id); showHarness(); }}>Switch</Button>
        <Button size="icon-xs" variant="ghost" className="rounded-full text-muted-foreground" aria-label="Dismiss" onClick={() => setHarnessState({ ready: null })}><X /></Button>
      </div>
    );
  }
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

function Ring({ pct }: { pct: number }) {
  const c = 2 * Math.PI * 15;
  return (
    <svg viewBox="0 0 36 36" className="size-4 -rotate-90" role="img" aria-label={`${pct}% downloaded`}>
      <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-muted" />
      <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-foreground transition-[stroke-dasharray] duration-500" strokeDasharray={`${(pct / 100) * c} ${c}`} />
    </svg>
  );
}
