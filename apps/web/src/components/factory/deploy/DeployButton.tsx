import { lazy, Suspense, useEffect, useRef, useState } from "react";
import ChevronDown from "lucide-react/icons/chevron-down";
import RefreshCw from "lucide-react/icons/refresh-cw";
import Rocket from "lucide-react/icons/rocket";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { OPEN_PUBLISH_EVENT } from "@/deploy/approvals";
import { feedPublish, planNow, planOf, publishState, usePublish } from "@/deploy/publish";
import { ENV_LABEL, primaryOf } from "@/deploy/sites";
import { targetOffered } from "@/deploy/targets";
import type { DeployRecord, Site } from "@/deploy/types";
import { deployRun, fixtureMode, useDeployRun } from "@/deploy/state";
import { feedSync, useSyncStatus, type SyncStatus } from "@/deploy/sync";
import { getState, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { Spinner } from "@/components/ui/spinner";
import { SecurityHost } from "../security/SecurityHost";
import { CheckHost } from "../checks/CheckHost";
import { openAllProjects } from "../projectDialog";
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

/** Publish opened from the button or elsewhere: the default site again when its host needs setting up, else the first question. */
function wizardFor(add: boolean) {
  const { sites, primary } = publishState();
  const f = getState();
  const kind = f.projects.find((p) => p.id === f.projectId)?.kind ?? "next";
  const site = add ? undefined : primaryOf(sites ?? [], primary);
  return { open: true, add, resume: site && targetOffered(site.provider, kind) ? site : null };
}

/** The button's label in each state. */
const LABEL = { publish: "Publish", running: "Updating…", update: "Update", fix: "Needs a fix", live: "Live" } as const;

const SYNC_TIP: Record<SyncStatus["state"], string> = {
  off: "",
  pending: "Syncs in a moment",
  checking: "Checking for changes",
  deploying: "Syncing",
  synced: "In sync",
  failed: "The last sync failed",
};

// Publish (and through it the deployers, three.js and the provider SDKs) loads on first open;
// hovering or focusing the button, or an idle moment after start, fetches it early.
const loadWizard = () => import("./PublishWizard");
const SitesCard = lazy(() => import("./SitesCard").then((m) => ({ default: m.SitesCard })));
const PublishWizard = lazy(() => loadWizard().then((m) => ({ default: m.PublishWizard })));
const PutLiveDialog = lazy(() => import("./PutLiveDialog").then((m) => ({ default: m.PutLiveDialog })));
let prefetched = false;
const prefetch = () => { if (!prefetched) { prefetched = true; void loadWizard(); } };

/**
 * The top bar's Publish button. The first click picks a host (./PublishWizard), which makes
 * the project's first site; after that a click updates the default site when its files changed,
 * and shows the card either way. The arrow beside it opens the card alone. With several sites
 * it names the default site's environment. A dot says the files changed since the last publish;
 * a running publish shows on it.
 */
export function DeployButton() {
  // Publish's steps (./PublishWizard): the first site, another one, a test link beside the live
  // site, or a site whose host needs signing in again.
  const [wizard, setWizard] = useState<{ open: boolean; add?: boolean; test?: boolean; resume?: Site | null }>({ open: false });
  const open = wizard.open;
  const [putLive, setPutLive] = useState<{ live: Site; from: { site: Site; rec: DeployRecord } } | null>(null);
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
    if (wasRunning.current && status === "done" && !open && r.siteId && r.projectId === projectId && !r.auto) setCard(true);
    wasRunning.current = status === "running";
  }, [status, open, projectId]);

  // A site to publish again whose host needs setting up, or none for the first question.
  const openDialog = (add = false) => { setCard(false); setWizard(wizardFor(add)); };
  // The agent's publish card, the command menu and Sites open it (src/deploy/approvals.ts).
  useEffect(() => {
    const on = (e: Event) => { setCard(false); setWizard(wizardFor(!!(e as CustomEvent<{ add?: boolean } | undefined>).detail?.add)); };
    window.addEventListener(OPEN_PUBLISH_EVENT, on);
    return () => window.removeEventListener(OPEN_PUBLISH_EVENT, on);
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
    promote: (live, from) => { setCard(false); setPutLive({ live, from }); },
    add: () => openDialog(true),
    test: () => { setCard(false); setWizard({ open: true, test: true }); },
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
    if (planNow().kind === "pick" && !sites.length) { click(); return; }
    setCard((c) => !c);
  };

  const live = plan.kind === "update" ? plan.last.url.replace(/^https:\/\//, "") : null;
  const sick = plan.kind === "update" && plan.last.health && !plan.last.health.ok;
  // The label is the state: what a click does next.
  const state: keyof typeof LABEL = status === "running" ? "running" : plan.kind !== "update" ? "publish" : status === "error" || sync.state === "failed" || sick ? "fix" : changed ? "update" : "live";
  const tip = status === "running" ? phase || "Publishing" : syncTip ?? (changed ? "Changes since last publish" : live ?? "Get a link to share");
  return (
    <>
      <Popover open={card} onOpenChange={setCard}>
        <PopoverAnchor asChild>
          {/* One filled control, as in the design: Publish, the default site's environment and its
              state, then (with several sites) the arrow that opens them all. */}
          <div className={cn("flex h-7 items-center rounded-md transition-colors",
            state === "update" ? "bg-primary text-primary-foreground hover:bg-primary/90" : state === "fix" ? "bg-destructive/10 text-destructive hover:bg-destructive/15" : "bg-secondary text-secondary-foreground hover:bg-accent",
            card && state !== "update" && "bg-accent")}>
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
                  className={cn("h-7 gap-1.5 px-2.5 text-ui text-inherit hover:bg-transparent hover:text-inherit dark:hover:bg-transparent", many && "pr-2")}
                >
                  {state === "running" ? <Spinner className="text-agent" /> : state === "publish" ? <Rocket className="size-3.5" /> : state === "update" ? <span className="size-1.5 rounded-full bg-agent" /> : state === "fix" ? <span className="size-1.5 rounded-full bg-destructive" /> : sync.state !== "off" ? <RefreshCw className="size-3 text-ok" /> : <span className="size-1.5 rounded-full bg-ok" />}
                  {LABEL[state]}
                  {many && plan.kind === "update" && <span className={cn("rounded-full px-1.5 text-2xs leading-4 font-medium max-sm:hidden", state === "update" ? "bg-background/15" : "bg-agent-soft text-agent")}>{ENV_LABEL[plan.site.env]}</span>}
                </Button>
              </TooltipTrigger>
              {!card && <TooltipContent>{tip}</TooltipContent>}
            </Tooltip>
            {many && (
              <>
                <span aria-hidden className="h-3.5 w-px bg-border" />
                <Button ref={arrow} variant="ghost" size="sm" onClick={toggleCard} aria-label="All sites" aria-expanded={card} className="h-7 px-1.5 text-inherit opacity-70 hover:bg-transparent hover:text-inherit hover:opacity-100 dark:hover:bg-transparent">
                  <ChevronDown className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        </PopoverAnchor>
        {sites.length > 0 && (
          <PopoverContent align="start" className="w-96 max-w-[calc(100vw-1.5rem)] p-2" onOpenAutoFocus={(e) => e.preventDefault()}
            // The buttons toggle the card themselves.
            onInteractOutside={(e) => { if (button.current?.contains(e.target as Node) || arrow.current?.contains(e.target as Node)) e.preventDefault(); }}>
            <Suspense fallback={<div className="h-52" />}>
              <SitesCard projectId={projectId} sites={sites} primary={plan.kind === "update" ? plan.site.id : pub.primary} changed={pub.changed} linuxReady={linuxReady} actions={actions} />
            </Suspense>
          </PopoverContent>
        )}
      </Popover>
      <Suspense fallback={null}>
        {wizard.open && <PublishWizard open add={wizard.add} test={wizard.test} resume={wizard.resume} onOpenChange={(o) => { if (!o) setWizard({ open: false }); }} />}
        {putLive && <PutLiveDialog open onOpenChange={(o) => { if (!o) setPutLive(null); }} projectId={projectId} projectName={projectName} live={putLive.live} from={putLive.from} />}
      </Suspense>
      <SecurityHost />
      <CheckHost />
    </>
  );
}
