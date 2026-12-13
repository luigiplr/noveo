import { lazy, Suspense, useEffect, useState } from "react";
import { Loader2, RefreshCw, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDeployRun } from "@/deploy/state";
import { feedSync, useSyncStatus, type SyncStatus } from "@/deploy/sync";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";

/** Feeds Keep in sync the state it waits on (src/deploy/sync.ts). Mounted once, with the button. */
function useDeploySync() {
  const projectId = useFactory((s) => s.projectId);
  const projectName = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "My app");
  const filesRev = useFactory((s) => s.filesRev);
  const busy = useFactory((s) => s.busy);
  const buildError = useFactory((s) => s.buildError);
  const linuxReady = useFactory((s) => s.linuxReady);
  const run = useDeployRun((s) => s.status);
  useEffect(() => {
    feedSync({ projectId, projectName, filesRev, busy, buildError, linuxReady, run });
  }, [projectId, projectName, filesRev, busy, buildError, linuxReady, run]);
}

const SYNC_TIP: Record<SyncStatus["state"], string> = {
  off: "",
  pending: "Syncs in a moment",
  checking: "Checking for changes",
  deploying: "Syncing",
  synced: "In sync",
  failed: "The last sync failed",
};

// The dialog (and through it the deployers, three.js and the provider SDKs) loads on first
// open; hovering or focusing the button, or an idle moment after start, fetches it early.
const loadDialog = () => import("./DeployDialog");
const DeployDialog = lazy(() => loadDialog().then((m) => ({ default: m.DeployDialog })));
let prefetched = false;
const prefetch = () => { if (!prefetched) { prefetched = true; void loadDialog(); } };

/** The top bar's Deploy button. A running deploy shows on it. */
export function DeployButton() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const status = useDeployRun((s) => s.status);
  const phase = useDeployRun((s) => s.phase);
  const live = useDeployRun((s) => (s.status === "done" && s.provider !== "zip" ? s.result?.url.replace(/^https:\/\//, "") : undefined));
  useDeploySync();
  const sync = useSyncStatus();
  const syncTip = sync.state === "off" ? null : sync.state === "pending" && sync.wait ? sync.wait : SYNC_TIP[sync.state];
  useEffect(() => {
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = idle ? idle(prefetch, { timeout: 15_000 }) : window.setTimeout(prefetch, 8000);
    return () => { if (!idle) clearTimeout(t); };
  }, []);
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onPointerEnter={prefetch}
            onFocus={prefetch}
            onClick={() => { setMounted(true); setOpen(true); }}
            className={cn("h-7 gap-1.5 px-2 text-[13px] text-muted-foreground hover:text-foreground", status === "running" && "text-foreground")}
          >
            {status === "running" ? <Loader2 className="size-3.5 animate-spin text-agent" /> : sync.state !== "off" ? <RefreshCw className="size-3.5" /> : <Rocket className="size-3.5" />}
            Deploy
            {sync.state === "pending" || sync.state === "checking" ? <span className="size-1.5 rounded-full bg-agent" /> :
              status === "done" || (status === "idle" && sync.state === "synced") ? <span className="size-1.5 rounded-full bg-ok" /> :
              status === "error" || sync.state === "failed" ? <span className="size-1.5 rounded-full bg-destructive" /> : null}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{status === "running" ? phase || "Deploying" : syncTip ?? live ?? "To your own account"}</TooltipContent>
      </Tooltip>
      {mounted && (
        <Suspense fallback={null}>
          <DeployDialog open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
}
