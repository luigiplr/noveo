// The card under the Publish button: every site of the project, one row each with its link, its
// environment and state, and one action (Update, Promote, or Copy and Open). The default site is
// highlighted. Underneath: Add a site, and the QR code of the default site's link. A project with
// one site gets a fuller card instead: the site's picture, its link, and the one thing to do now.
import { useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import ExternalLink from "lucide-react/icons/external-link";
import Plus from "lucide-react/icons/plus";
import QrCode from "lucide-react/icons/qr-code";
import RefreshCw from "lucide-react/icons/refresh-cw";
import Settings2 from "lucide-react/icons/settings-2";
import Square from "lucide-react/icons/square";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { cancelDeploy, canPromote } from "@/deploy";
import { ago } from "@/deploy/publishPlan";
import { ENV_LABEL, liveOf, newerElsewhere, promoteSource } from "@/deploy/sites";
import { siteRunOf, useDeployRun } from "@/deploy/state";
import { useSyncStatus } from "@/deploy/sync";
import type { DeployRecord, Site } from "@/deploy/types";
import { cn } from "@/ui/utils";
import { SitePicture } from "../SitePicture";

export type SiteActions = {
  update: (site: Site, allowDrops?: boolean) => void;
  /** Opens "Put it live?" (./PutLiveDialog) for the live site, from another site's deploy. */
  promote: (site: Site, from: { site: Site; rec: DeployRecord }) => void;
  add: () => void;
  /** Adds a test link beside the live site (./PublishWizard `test`). */
  test: () => void;
  settings: () => void;
};

/** Re-renders every half minute, for "2 min ago". */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** A link as a QR code, drawn by `qrcode` (loaded with the card). Black on white, so it scans in dark mode too. */
export function Qr({ url }: { url: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode")
      .then((q) => q.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }))
      .then((s) => live && setSvg(s), () => live && setSvg(null));
    return () => { live = false; };
  }, [url]);
  return (
    <div role="img" aria-label={`QR code for ${url}`} className="size-28 shrink-0 overflow-hidden rounded-md border bg-white [&_svg]:size-full"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />
  );
}

export function SitesCard({ projectId, sites, primary, changed, linuxReady, actions }: {
  projectId: string;
  sites: Site[];
  primary: string | null;
  changed: Record<string, boolean>;
  linuxReady: boolean;
  actions: SiteActions;
}) {
  const [qr, setQr] = useState(false);
  const live = sites.filter((s) => liveOf(s)).length;
  const main = sites.find((s) => s.id === primary) ?? sites[0];
  const qrUrl = main && liveOf(main)?.url;
  if (sites.length === 1 && main) return <OneSite projectId={projectId} site={main} changed={!!changed[main.id]} linuxReady={linuxReady} actions={actions} />;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 pr-0.5 pl-1.5">
        <span className="flex-1 text-xs text-muted-foreground">{live ? `Live in ${live} ${live === 1 ? "place" : "places"}` : "Not published yet"}</span>
        <Button size="icon-xs" variant="ghost" className="text-muted-foreground" aria-label="Sites settings" title="Sites settings" onClick={actions.settings}>
          <Settings2 className="size-3.5" />
        </Button>
      </div>
      {sites.map((s) => (
        <SiteRow key={s.id} projectId={projectId} site={s} sites={sites} primary={s.id === main?.id} changed={!!changed[s.id]} linuxReady={linuxReady} actions={actions} />
      ))}
      {qr && qrUrl && (
        <div className="flex items-center gap-3 px-1.5 pt-1.5">
          <Qr url={qrUrl} />
          <p className="min-w-0 text-xs text-muted-foreground">Scan to open <span className="font-mono break-all text-foreground">{qrUrl.replace(/^https:\/\//, "")}</span> on a phone.</p>
        </div>
      )}
      <div className="mt-1 flex gap-1.5 border-t pt-2">
        <Button size="sm" variant="outline" className="flex-1" onClick={actions.add}><Plus className="size-3.5" /> Add a site</Button>
        <Button size="sm" variant="outline" className="flex-1" disabled={!qrUrl} aria-pressed={qr} onClick={() => setQr((v) => !v)}><QrCode className="size-3.5" /> {qr ? "Hide QR code" : "QR code"}</Button>
      </div>
    </div>
  );
}

/** One site: its picture and link, how it's doing, and the one thing to do now. */
function OneSite({ projectId, site, changed, linuxReady, actions }: { projectId: string; site: Site; changed: boolean; linuxReady: boolean; actions: SiteActions }) {
  const now = useNow();
  const [qr, setQr] = useState(false);
  const run = useDeployRun((s) => siteRunOf(s, projectId, site.id));
  const error = useDeployRun((s) => (siteRunOf(s, projectId, site.id) === "error" ? s.error : null));
  const phase = useDeployRun((s) => s.phase);
  const fraction = useDeployRun((s) => s.fraction);
  const last = liveOf(site);
  const url = last?.url;
  const sick = !!last?.health && !last.health.ok;
  const testable = site.provider === "vercel" || site.provider === "noveo";
  const kind = site.env === "production" ? "Live" : ENV_LABEL[site.env];
  const status = !last ? "Not online yet" : changed ? `${kind} · your changes aren't in it yet` : `${kind} · updated ${ago(last.at, now)}`;
  return (
    <div className="flex flex-col gap-3 p-1.5">
      <div className="flex items-center gap-3">
        <SitePicture stage={{ live: last ? 1 : 0, busy: run === "running" ? 1 : 0, error: error || sick ? 1 : 0 }} className="h-14 w-16 shrink-0" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-1">
            {url
              ? <a href={url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-mono text-ui font-medium underline-offset-2 hover:underline">{url.replace(/^https:\/\//, "")}</a>
              : <span className="min-w-0 truncate font-mono text-ui font-medium">{site.name}</span>}
            {url && <CopyIcon url={url} />}
          </div>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <StatusDot tone={error || sick ? "error" : !last ? "muted" : changed ? "agent" : "ok"} />
            <span className="truncate">{status}</span>
          </p>
        </div>
      </div>
      {run === "running" ? (
        <div className="space-y-1.5 rounded-lg border bg-surface p-3">
          <div className="flex items-center gap-2 text-ui"><Spinner className="text-agent" /><span className="flex-1 truncate">{phase || "Updating"}</span><Button size="xs" variant="ghost" className="text-muted-foreground" onClick={cancelDeploy}><Square className="size-2.5 fill-current" /> Stop</Button></div>
          <div className="h-1 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full bg-agent transition-[width] duration-300", fraction === null && "animate-pulse")} style={{ width: fraction === null ? "100%" : `${Math.max(4, Math.round(fraction * 100))}%`, opacity: fraction === null ? 0.5 : 1 }} /></div>
        </div>
      ) : error || sick ? (
        <div className="space-y-2.5 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-ui">{error ? "The last update didn't go out." : `The site answered ${last?.health?.status ?? "nothing"} after its last update.`}</p>
          {error && <p className="text-xs text-muted-foreground">{error.message}</p>}
          <Button size="sm" className="w-full" disabled={!linuxReady} onClick={() => actions.update(site, error?.code === "drops")}>{error?.code === "drops" ? "Delete the data and update" : "Try again"}</Button>
        </div>
      ) : changed || !last ? (
        <div className="space-y-2">
          <Button className="w-full" disabled={!linuxReady || run === "queued"} onClick={() => actions.update(site)}>{!linuxReady ? "Starting Linux…" : !last ? "Put it online" : site.env === "production" ? "Update live site" : "Update"}</Button>
          {last && testable && site.env === "production" && <button type="button" onClick={actions.test} className="mx-auto block text-xs text-muted-foreground hover:text-foreground">Try them on a test link first</button>}
        </div>
      ) : null}
      {url && (
        <div className="flex gap-1.5">
          <Button asChild size="sm" variant="outline" className="flex-1"><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open site</a></Button>
          <Button size="sm" variant={qr ? "secondary" : "outline"} aria-pressed={qr} onClick={() => setQr((v) => !v)}><QrCode className="size-3.5" /> QR code</Button>
        </div>
      )}
      {qr && url && (
        <div className="flex items-center gap-3 rounded-lg border bg-surface p-2.5">
          <Qr url={url} />
          <p className="text-xs text-muted-foreground">Scan it to open the site on a phone.</p>
        </div>
      )}
      <div className="-mx-1.5 -mb-1.5 flex items-center justify-between gap-2 border-t px-1.5 pt-1.5">
        {testable && site.env === "production" && last && !changed && !run
          ? <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={actions.test}><Plus className="size-3" /> Add a test link</Button>
          : <span />}
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={actions.settings}><Settings2 className="size-3" /> Site settings</Button>
      </div>
    </div>
  );
}

function SiteRow({ projectId, site, sites, primary, changed, linuxReady, actions }: {
  projectId: string;
  site: Site;
  sites: Site[];
  primary: boolean;
  changed: boolean;
  linuxReady: boolean;
  actions: SiteActions;
}) {
  const now = useNow();
  const run = useDeployRun((s) => siteRunOf(s, projectId, site.id));
  const error = useDeployRun((s) => (siteRunOf(s, projectId, site.id) === "error" ? s.error : null));
  const phase = useDeployRun((s) => s.phase);
  const fraction = useDeployRun((s) => s.fraction);
  const action = useDeployRun((s) => s.action);
  const syncing = useSyncStatus().sites[site.id]?.state;
  const last = liveOf(site);
  const url = last?.url;
  const newer = site.env === "production" ? newerElsewhere(sites, site) : undefined;
  const from = newer && canPromote(site.provider) ? promoteSource(sites, site) : null;
  const sick = last?.health && !last.health.ok;

  const sub =
    run === "running" ? phase || "Publishing" :
    run === "queued" ? "Waits for the deploy before it" :
    error ? error.message :
    !last ? "Not published yet" :
    sick ? `Answered ${last.health?.status ?? "nothing"} after its last deploy` :
    changed ? `Changes since ${ago(last.at, now)}` :
    from ? `Live ${ago(last.at, now)} · ${ENV_LABEL[from.site.env]} is newer` :
    syncing === "synced" && site.updates === "change" ? "In sync" :
    `Live ${ago(last.at, now)}`;

  return (
    <div className={cn("flex flex-col gap-1.5 rounded-lg px-2 py-2", primary && "bg-accent/70")}>
      <div className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="flex w-2.5 shrink-0 justify-center">
              {run === "running" ? <Spinner className="size-2.5 text-agent" /> :
                error || sick ? <span aria-label="Failed" className="size-1.5 rounded-full bg-destructive" /> :
                site.updates === "change" ? <RefreshCw aria-label="Kept in sync" className="size-2.5 text-ok" /> :
                changed ? <span aria-label="Changes waiting" className="size-1.5 rounded-full bg-agent" /> :
                last ? <span aria-label="Live" className="size-1.5 rounded-full bg-ok" /> : <span className="size-1.5 rounded-full bg-muted-foreground/40" />}
            </span>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="truncate font-mono text-ui font-medium underline-offset-2 hover:underline">{url.replace(/^https:\/\//, "")}</a>
            ) : (
              <span className="truncate font-mono text-ui font-medium">{site.name}</span>
            )}
          </div>
          <p className={cn("truncate pl-4 text-2xs text-muted-foreground", (error || sick) && "text-destructive")} title={sub}>
            {ENV_LABEL[site.env]}{primary ? " · default" : ""} · {sub}
          </p>
        </div>
        {run === "running" ? (
          <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={cancelDeploy}><Square className="size-2.5 fill-current" /> Stop</Button>
        ) : error?.code === "drops" ? (
          <Button size="xs" variant="outline" className="shrink-0" onClick={() => (from && action === "promote" ? actions.promote(site, from) : actions.update(site, true))}>Run it anyway</Button>
        ) : changed || !last || error ? (
          <Button size="xs" variant={primary ? "default" : "outline"} className="shrink-0" disabled={!linuxReady || run === "queued"} onClick={() => actions.update(site)}>
            {!last ? "Publish" : error ? "Try again" : "Update"}
          </Button>
        ) : from ? (
          <Button size="xs" variant="outline" className="shrink-0" onClick={() => actions.promote(site, from)}>Put it live</Button>
        ) : url ? (
          <span className="flex shrink-0 gap-0.5">
            <CopyIcon url={url} />
            <Button asChild size="icon-xs" variant="ghost" className="text-muted-foreground">
              <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${url.replace(/^https:\/\//, "")}`}><ExternalLink className="size-3.5" /></a>
            </Button>
          </span>
        ) : null}
      </div>
      {run === "running" && (
        <div className="ml-4 h-1 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full bg-agent transition-[width] duration-300", fraction === null && "animate-pulse")}
            style={{ width: fraction === null ? "100%" : `${Math.max(4, Math.round(fraction * 100))}%`, opacity: fraction === null ? 0.5 : 1 }} />
        </div>
      )}
    </div>
  );
}

function CopyIcon({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="icon-xs" variant="ghost" className="text-muted-foreground" aria-label="Copy link"
      onClick={() => void navigator.clipboard?.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}>
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
    </Button>
  );
}
