import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { RefreshCw, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OPEN_PUBLISH_EVENT } from "@/deploy/approvals";
import { feedPublish, planNow, usePublish } from "@/deploy/publish";
import { publishPlan } from "@/deploy/publishPlan";
import { hostIds } from "@/deploy/targets";
import { deployRun, fixtureMode, useDeployRun } from "@/deploy/state";
import { feedSync, useSyncStatus, type SyncStatus } from "@/deploy/sync";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { SecurityHost } from "../security/SecurityHost";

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
  useEffect(() => {
    feedPublish({ projectId: projectId ?? "default", filesRev, busy, linuxReady, run });
  }, [projectId, filesRev, busy, linuxReady, run]);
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
const PublishCard = lazy(() => import("./PublishCard").then((m) => ({ default: m.PublishCard })));
let prefetched = false;
const prefetch = () => { if (!prefetched) { prefetched = true; void loadDialog(); } };

/**
 * The top bar's Publish button. The first click picks a host (the Deploy dialog); after that a
 * click updates the same place when the files changed, and shows the live link either way.
 * A dot says the files changed since the last publish; a running publish shows on it.
 */
export function DeployButton() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [card, setCard] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const status = useDeployRun((s) => s.status);
  const phase = useDeployRun((s) => s.phase);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const projectName = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "My app");
  const linuxReady = useFactory((s) => s.linuxReady) || fixtureMode();
  useDeploySync();
  const sync = useSyncStatus();
  const pub = usePublish();
  const plan = pub.projectId === projectId ? publishPlan(pub.prefs, (p) => !!pub.connected[p], undefined, hostIds()) : { kind: "pick" as const };
  const changed = plan.kind === "update" && pub.changed;
  const syncTip = sync.state === "off" ? null : sync.state === "pending" && sync.wait ? sync.wait : SYNC_TIP[sync.state];
  useEffect(() => {
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = idle ? idle(prefetch, { timeout: 15_000 }) : window.setTimeout(prefetch, 8000);
    return () => { if (!idle) clearTimeout(t); };
  }, []);

  // A first publish from the dialog ends on the card, as every later one does.
  const wasRunning = useRef(false);
  useEffect(() => {
    const r = deployRun();
    if (wasRunning.current && status === "done" && open && r.provider !== "zip" && r.projectId === projectId && !r.auto) { setOpen(false); setCard(true); }
    wasRunning.current = status === "running";
  }, [status, open, projectId]);

  const openDialog = () => { setCard(false); setMounted(true); setOpen(true); };
  // The agent's publish card opens it for a target that needs setting up (src/deploy/approvals.ts).
  useEffect(() => {
    const show = () => { setCard(false); setMounted(true); setOpen(true); };
    window.addEventListener(OPEN_PUBLISH_EVENT, show);
    return () => window.removeEventListener(OPEN_PUBLISH_EVENT, show);
  }, []);
  /** Update the last publish's host. A host behind CORS needs the extension or Relay first. */
  const update = async () => {
    const now = planNow();
    if (now.kind !== "update" || deployRun().status === "running") return;
    const mod = await import("@/deploy");
    if (mod.needsBridge(now.provider) && !(await (await import("@/deploy/reach")).canReachBlocked())) { openDialog(); return; }
    void mod.runDeploy(now.provider, { projectId, projectName, name: now.name });
  };
  const click = () => {
    if (card) { setCard(false); return; }
    if (planNow().kind === "pick") { openDialog(); return; }
    setCard(true);
    if (changed && linuxReady && status !== "running") void update();
  };

  const tip = status === "running" ? phase || "Publishing" : syncTip ?? (changed ? "Changes since last publish" : plan.kind === "update" ? plan.last.url.replace(/^https:\/\//, "") : "Get a link to share");
  return (
    <>
      <Popover open={card} onOpenChange={setCard}>
        <Tooltip>
          <PopoverAnchor asChild>
            <TooltipTrigger asChild>
              <Button
                ref={button}
                variant="ghost"
                size="sm"
                onPointerEnter={prefetch}
                onFocus={prefetch}
                onClick={click}
                aria-expanded={card}
                className={cn("h-7 gap-1.5 px-2 text-ui text-muted-foreground hover:text-foreground", (status === "running" || card) && "text-foreground")}
              >
                {status === "running" ? <Spinner className="text-agent" /> : sync.state !== "off" ? <RefreshCw className="size-3.5" /> : <Rocket className="size-3.5" />}
                Publish
                {changed || sync.state === "pending" || sync.state === "checking" ? <span aria-label="Changes since last publish" className="size-1.5 rounded-full bg-agent" /> :
                  status === "error" || sync.state === "failed" ? <StatusDot tone="error" /> :
                  plan.kind === "update" ? <StatusDot tone="ok" /> : null}
              </Button>
            </TooltipTrigger>
          </PopoverAnchor>
          {!card && <TooltipContent>{tip}</TooltipContent>}
        </Tooltip>
        {plan.kind === "update" && (
          <PopoverContent align="start" className="w-80 p-3.5" onOpenAutoFocus={(e) => e.preventDefault()}
            // The button toggles the card itself.
            onInteractOutside={(e) => { if (button.current?.contains(e.target as Node)) e.preventDefault(); }}>
            <Suspense fallback={<div className="h-52" />}>
              <PublishCard
                provider={plan.provider}
                last={plan.last}
                projectId={projectId}
                changed={changed}
                linuxReady={linuxReady}
                onUpdate={() => void update()}
                onSettings={openDialog}
              />
            </Suspense>
          </PopoverContent>
        )}
      </Popover>
      {mounted && (
        <Suspense fallback={null}>
          <DeployDialog open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
      <SecurityHost />
    </>
  );
}
