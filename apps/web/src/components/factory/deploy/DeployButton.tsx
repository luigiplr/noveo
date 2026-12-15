import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ChevronDown, RefreshCw, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OPEN_PUBLISH_EVENT } from "@/deploy/approvals";
import { feedPublish, planNow, planOf, publishState, usePublish } from "@/deploy/publish";
import { ENV_LABEL } from "@/deploy/sites";
import type { DeployRecord, Site } from "@/deploy/types";
import { deployRun, fixtureMode, useDeployRun } from "@/deploy/state";
import { feedSync, useSyncStatus, type SyncStatus } from "@/deploy/sync";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { SecurityHost } from "../security/SecurityHost";
import { openAllProjects } from "../AllProjects";
import type { SiteActions } from "./SitesCard";
import "./commands";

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
const SitesCard = lazy(() => import("./SitesCard").then((m) => ({ default: m.SitesCard })));
let prefetched = false;
const prefetch = () => { if (!prefetched) { prefetched = true; void loadDialog(); } };

/**
 * The top bar's Publish button. The first click picks a host (the Publish dialog), which makes
 * the project's first site; after that a click updates the default site when its files changed,
 * and shows the card either way. The arrow beside it opens the card alone. With several sites
 * it names the default site's environment. A dot says the files changed since the last publish;
 * a running publish shows on it.
 */
export function DeployButton() {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [card, setCard] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const arrow = useRef<HTMLButtonElement>(null);
  const status = useDeployRun((s) => s.status);
  const phase = useDeployRun((s) => s.phase);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const projectName = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "My app");
  const linuxReady = useFactory((s) => s.linuxReady) || fixtureMode();
  useDeploySync();
  const sync = useSyncStatus();
  const pub = usePublish();
  const plan = pub.projectId === projectId ? planOf(pub) : { kind: "pick" as const };
  const sites = pub.projectId === projectId ? pub.sites ?? [] : [];
  const many = sites.length > 1;
  const changed = plan.kind === "update" && !!pub.changed[plan.site.id];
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
    if (wasRunning.current && status === "done" && open && r.siteId && r.projectId === projectId && !r.auto) { setOpen(false); setCard(true); }
    wasRunning.current = status === "running";
  }, [status, open, projectId]);

  const openDialog = (add = false) => { setCard(false); setAdding(add); setMounted(true); setOpen(true); };
  // The agent's publish card opens it for a target that needs setting up (src/deploy/approvals.ts).
  useEffect(() => {
    const show = (e: Event) => { setCard(false); setAdding(!!(e as CustomEvent<{ add?: boolean } | undefined>).detail?.add); setMounted(true); setOpen(true); };
    window.addEventListener(OPEN_PUBLISH_EVENT, show);
    return () => window.removeEventListener(OPEN_PUBLISH_EVENT, show);
  }, []);

  /** A host behind CORS needs the extension or Relay first: the dialog says how. */
  const reachable = async (site: Site) => {
    const mod = await import("@/deploy");
    if (mod.needsBridge(site.provider) && !(await (await import("@/deploy/reach")).canReachBlocked())) { openDialog(); return null; }
    return mod;
  };
  const actions: SiteActions = {
    update: async (site, allowDrops) => {
      if (deployRun().status === "running" && deployRun().siteId === site.id) return;
      const mod = await reachable(site);
      if (mod) void mod.publishSite(projectId, site.id, { projectName, allowDrops });
    },
    promote: async (site: Site, from: DeployRecord, allowDrops?: boolean) => {
      const mod = await reachable(site);
      if (mod) void mod.promoteSite(projectId, site.id, from, { projectName, allowDrops });
    },
    add: () => openDialog(true),
    settings: () => { setCard(false); openAllProjects(projectId, "sites"); },
  };
  const click = () => {
    if (card) { setCard(false); return; }
    const now = planNow();
    if (now.kind === "pick") { openDialog(); return; }
    setCard(true);
    if (publishState().changed[now.site.id] && linuxReady && status !== "running") actions.update(now.site);
  };
  const toggleCard = () => {
    if (planNow().kind === "pick" && !sites.length) { openDialog(); return; }
    setCard((c) => !c);
  };

  const live = plan.kind === "update" ? plan.last.url.replace(/^https:\/\//, "") : null;
  const tip = status === "running" ? phase || "Publishing" : syncTip ?? (changed ? "Changes since last publish" : live ?? "Get a link to share");
  const dot = changed || sync.state === "pending" || sync.state === "checking" ? <span aria-label="Changes since last publish" className="size-1.5 rounded-full bg-agent" /> :
    status === "error" || sync.state === "failed" ? <StatusDot tone="error" /> :
    plan.kind === "update" ? <StatusDot tone="ok" /> : null;
  return (
    <>
      <Popover open={card} onOpenChange={setCard}>
        <PopoverAnchor asChild>
          {/* One filled control, as in the design: Publish, the default site's environment and its
              state, then (with several sites) the arrow that opens them all. */}
          <div className={cn("flex h-7 items-center rounded-md bg-secondary text-secondary-foreground transition-colors hover:bg-accent", card && "bg-accent")}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  ref={button}
                  variant="ghost"
                  size="sm"
                  onPointerEnter={prefetch}
                  onFocus={prefetch}
                  onClick={click}
                  aria-expanded={card}
                  className={cn("h-7 gap-1.5 px-2.5 text-ui text-foreground hover:bg-transparent dark:hover:bg-transparent", many && "pr-2")}
                >
                  {status === "running" ? <Spinner className="text-agent" /> : sync.state !== "off" ? <RefreshCw className="size-3.5" /> : <Rocket className="size-3.5" />}
                  Publish
                  {plan.kind === "update" && <span className="rounded-full bg-agent-soft px-1.5 text-2xs leading-4 font-medium text-agent max-sm:hidden">{ENV_LABEL[plan.site.env]}</span>}
                  {dot}
                </Button>
              </TooltipTrigger>
              {!card && <TooltipContent>{tip}</TooltipContent>}
            </Tooltip>
            {many && (
              <>
                <span aria-hidden className="h-3.5 w-px bg-border" />
                <Button ref={arrow} variant="ghost" size="sm" onClick={toggleCard} aria-label="All sites" aria-expanded={card} className="h-7 px-1.5 text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent">
                  <ChevronDown className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        </PopoverAnchor>
        {sites.length > 0 && (
          <PopoverContent align="start" className={cn("p-3.5", many ? "w-96 p-2.5" : "w-80")} onOpenAutoFocus={(e) => e.preventDefault()}
            // The buttons toggle the card themselves.
            onInteractOutside={(e) => { if (button.current?.contains(e.target as Node) || arrow.current?.contains(e.target as Node)) e.preventDefault(); }}>
            <Suspense fallback={<div className="h-52" />}>
              {many || plan.kind !== "update" ? (
                <SitesCard projectId={projectId} sites={sites} primary={plan.kind === "update" ? plan.site.id : pub.primary} changed={pub.changed} linuxReady={linuxReady} actions={actions} />
              ) : (
                <PublishCard
                  site={plan.site}
                  last={plan.last}
                  projectId={projectId}
                  changed={changed}
                  linuxReady={linuxReady}
                  onUpdate={(allowDrops) => actions.update(plan.site, allowDrops)}
                  onSettings={actions.settings}
                  onAdd={actions.add}
                />
              )}
            </Suspense>
          </PopoverContent>
        )}
      </Popover>
      {mounted && (
        <Suspense fallback={null}>
          <DeployDialog open={open} add={adding} onOpenChange={setOpen} />
        </Suspense>
      )}
      <SecurityHost />
    </>
  );
}
