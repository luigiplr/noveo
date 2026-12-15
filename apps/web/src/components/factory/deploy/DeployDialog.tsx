import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EXTENSION_OFFERED } from "@/extension";
import { Cable, Check, ChevronDown, CircleAlert, Copy, Database, ExternalLink, LayoutDashboard, Link2, RefreshCw, Rocket, Sparkles, Square, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cancelDeploy, nameFor, needsBridge, publishSite, resetDeploy, runDownload, targetOf, useDeployRun, type ProviderId } from "@/deploy";
import { deployTargets, targetOffered, targetsFor } from "@/deploy/targets";
import { useDeployEnvNames } from "@/deploy/env";
import { envSummary } from "@/deploy/envVars";
import { fixtureMode } from "@/deploy/fixtures";
import { ago } from "@/deploy/publishPlan";
import { useReachBlocked } from "@/deploy/reach";
import { slug } from "@/deploy/source";
import { projectPrefs, projectSecrets, type CredentialProvider } from "@/deploy/store";
import { defaultUpdates, ENV_LABEL, ENVS, liveOf, newSite, nextEnv, primaryOf } from "@/deploy/sites";
import { useProjectSites } from "@/deploy/useSites";
import type { DeployRecord, LogLine, ProjectDeployPrefs, Site, SiteEnv } from "@/deploy/types";
import { Segmented } from "@/components/ui/segmented";
import { useFactory } from "@/ui/factory";
import { openWpDialog } from "@/wp/dialogs";
import { AgentHandoff } from "./AgentHandoff";
import { noticeTrio, SignInNoticePage } from "../SignInNotice";
import type { OAuthWarning } from "@/ui/oauth";
import { useCodeFolders, WpLivePanel } from "./WpLivePanel";
import { exec } from "@/linux";
import { RELAY_EVENT } from "@/relay";
import { cn } from "@/ui/utils";
import { ConnectedRow, ConnectForm, useCredential } from "./Connect";
import { LaunchBand } from "./LaunchBand";
import { FixButton, SecurityLine, SecurityPanel, toFix, useSecurityGate } from "../security/Security";
import { waiveSecurity } from "@/security/store";
import { Logo } from "./Logo";
import { NoveoAccountRow, NoveoTarget } from "./NoveoTarget";
import { SignInPanel } from "../account/SignInPanel";
import { PRO_LIVE, useAccount } from "@/account/session";

import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { Badge } from "@/components/ui/badge";


/** The connect form's id: the footer's Connect button submits it. */
const CONNECT_FORM = "deploy-connect";

/** A non-production site's name on a host that needs one per site: "my-app-preview". */
const envName = (base: string, env: SiteEnv, max: number) => (env === "production" ? base : slug(`${base}-${env === "development" ? "dev" : env}`, max));

/**
 * Publish: the first publish picks a host and makes the project's first site; Add a site (`add`)
 * makes another. With sites, it opens on the default one, to reconnect its host or publish it.
 * Each site's settings live in Project settings › Sites.
 */
export function DeployDialog({ open, add = false, onOpenChange }: { open: boolean; add?: boolean; onOpenChange: (o: boolean) => void }) {
  const projects = useFactory((s) => s.projects);
  const projectId = useFactory((s) => s.projectId);
  const linuxReady = useFactory((s) => s.linuxReady);
  const project = projects.find((p) => p.id === projectId);
  const projectName = project?.name ?? "My app";
  const pid = projectId ?? "default";
  // Each kind of project is offered its own targets (src/deploy/targets.ts `kinds`).
  const kind = project?.kind ?? "next";
  const wpSite = project?.wp?.site;
  const ids = targetsFor(kind).filter((p) => !targetOf(p).own);
  const firstTarget = ids.includes("vercel") ? "vercel" : ids[0] ?? "zip";
  const [handoff, setHandoff] = useState(false);
  // An unofficial sign-in's notice, as a step of this dialog (SignInNotice.tsx); `go` starts it.
  const [notice, setNotice] = useState<{ warning: OAuthWarning; go: () => void } | null>(null);

  const status = useDeployRun((s) => s.status);
  const runProvider = useDeployRun((s) => s.provider);
  const runProject = useDeployRun((s) => s.projectId);
  const runSite = useDeployRun((s) => s.siteId);
  const { sites, primary } = useProjectSites(open ? pid : null);
  const [prefs, setPrefs] = useState<ProjectDeployPrefs | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void projectPrefs.get(pid).then((p) => live && setPrefs(p));
    return () => { live = false; };
  }, [open, pid, status]);

  const [target, setTarget] = useState<ProviderId>("vercel");
  const [name, setName] = useState("");
  const [env, setEnv] = useState<SiteEnv>("production");
  const [updates, setUpdates] = useState<Site["updates"]>("click");
  // The site this publishes: an existing one (its host chosen again), or null for a new one.
  const [siteId, setSiteId] = useState<string | null>(null);

  /** The name a new site on `t` in `e` gets: Vercel shares the project with the other environments (each has its own alias). */
  const nameForNew = (t: ProviderId, e: SiteEnv, list: Site[]) => {
    const same = list.find((x) => x.provider === t && x.env === "production");
    if (t === "vercel" && same) return same.name;
    return envName(nameFor(t, projectName), e, targetOf(t).nameMax);
  };

  // Picked again when the dialog opens, the sites are read, or the project changes.
  const pickKey = `${open}:${add}:${!!sites}:${pid}:${kind}`;
  const [pickedFor, setPickedFor] = useState<string | null>(null);
  if (pickKey !== pickedFor && (!open || sites)) {
    setPickedFor(pickKey);
    if (!open) { setHandoff(false); setNotice(null); }
    if (open && sites) {
      const site = add ? undefined : status === "running" && runProject === pid && runSite ? sites.find((x) => x.id === runSite) : primaryOf(sites, primary);
      if (site && targetOffered(site.provider, kind)) {
        setSiteId(site.id); setTarget(site.provider); setName(site.name); setEnv(site.env); setUpdates(site.updates);
      } else {
        const e = nextEnv(sites);
        setSiteId(null); setTarget(firstTarget); setEnv(e); setUpdates(defaultUpdates(e)); setName(nameForNew(firstTarget, e, sites));
      }
    }
  }

  const choose = (t: ProviderId) => {
    if (status === "running") return;
    setTarget(t);
    setNotice(null);
    const same = sites?.find((x) => x.id === siteId);
    // Back to the site's own host: that site again. Another host: a new site.
    if (same && same.provider === t) { setName(same.name); setEnv(same.env); setUpdates(same.updates); }
    else {
      const e = add || !same ? env : nextEnv(sites ?? []);
      if (same) setSiteId(null);
      setEnv(e); setUpdates(defaultUpdates(e)); setName(nameForNew(t, e, sites ?? []));
    }
    if (status !== "idle") resetDeploy();
  };
  const chooseEnv = (e: SiteEnv) => {
    setEnv(e);
    setUpdates((u) => (u === "change" && e === "production" ? "click" : u === "click" && e !== "production" ? defaultUpdates(e) : u));
    if (!siteId) setName(nameForNew(target, e, sites ?? []));
  };

  const t = targetOf(target);
  // A saved token, for the targets that take one (Noveo hosting and a live site have their own account).
  const tokenTarget = t.needsAccount && !t.account;
  const cred = useCredential((tokenTarget ? target : "vercel") as CredentialProvider);
  // Noveo hosting signs in to a Noveo account (src/account), not a pasted token.
  const account = useAccount((s) => s.user);
  const connected = !t.needsAccount || (target === "noveo" ? !!account : t.liveSite ? !!wpSite : !!cred);
  // A host serves the app at a link; a live site is the person's own; a download is neither.
  const hosting = t.host && !t.liveSite;
  const site = sites?.find((x) => x.id === siteId && x.provider === target);
  const siteForEnv = site ?? (hosting ? { id: "new", env } : undefined);
  const [envRev, setEnvRev] = useState(0);
  const envLine = envSummary(useDeployEnvNames(open ? pid : null, `${status}:${envRev}`, siteForEnv));
  // A WordPress project pushes the folders ticked here (src/deploy/wordpress.ts).
  const folders = useCodeFolders(open && kind === "wordpress" && (linuxReady || fixtureMode()));
  const [pick, setPick] = useState<string[]>([]);
  const [pickFrom, setPickFrom] = useState<unknown>(null);
  if (folders && prefs && pickFrom !== folders) {
    setPickFrom(folders);
    const saved = prefs.picks?.["wp-live"]?.filter((f) => folders.includes(f));
    const own = project?.wp?.slug ? folders.filter((f) => f === `plugins/${project.wp!.slug}` || f === `themes/${project.wp!.slug}`) : [];
    setPick(saved?.length ? saved : own.length ? own : folders);
  }
  const [connecting, setConnecting] = useState(false);
  // Cloudflare and Railway answer servers only; the extension or a Relay can carry the calls.
  const bridged = ids.some(needsBridge);
  const reach = useReachBlocked(open && bridged, open && needsBridge(target));
  const blocked = needsBridge(target) && reach.ok === false;
  const checking = needsBridge(target) && reach.ok === undefined;
  const otherRun = status === "running" && runProject !== pid ? projects.find((p) => p.id === runProject)?.name ?? "Another project" : null;
  const last = site && liveOf(site);
  const cleanName = slug(name || projectName, targetOf(target).nameMax);
  const fixture = fixtureMode();
  const showRun = status !== "idle" && runProject === pid && (runSite ? runSite === siteId : runProvider === target);
  const running = status === "running";
  const waitingLinux = !fixture && !linuxReady;
  const zipDone = showRun && status === "done" && !t.host;
  const mode = blocked && !showRun ? "bridge" : !showRun || zipDone ? "idle" : running ? "launch" : status === "done" ? "done" : "error";
  // A second site under a name another site uses, on a host where names are one site each.
  const taken = !site && target !== "vercel" && !!sites?.some((x) => x.provider === target && x.name === cleanName);

  // The security check runs first (./security): a must fix holds the publish until it's fixed or waived.
  const security = useSecurityGate(pid, open && hosting);
  const held = security.blocked && hosting && !showRun;
  const noPick = !!t.liveSite && !pick.length;
  const deploy = async (anyway = false, allowDrops = false) => {
    if (running || !connected || waitingLinux || blocked || checking || security.checking || noPick || taken) return;
    setName(cleanName);
    if (anyway) waiveSecurity();
    else if (hosting && !fixture && !(await security.pass())) return;
    if (!t.host) { void runDownload(target, { projectId: pid, projectName }); return; }
    let id = site?.id;
    if (site) {
      if (site.name !== cleanName || site.env !== env || site.updates !== updates) await projectPrefs.patchSite(pid, site.id, (x) => ({ ...x, name: cleanName, env, updates }));
    } else {
      await projectPrefs.patchSites(pid, (list) => {
        const made = { ...newSite({ provider: target, name: cleanName, env, sites: list }), updates };
        id = made.id;
        return [...list, made];
      });
      setSiteId(id!);
    }
    void publishSite(pid, id!, { projectName, allowDrops, ...(t.liveSite ? { pick } : {}) });
  };
  const linkSite = () => { onOpenChange(false); openWpDialog({ kind: "connect", newProject: false }); };
  const runError = useDeployRun((s) => (showRun ? s.error : null));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        {open && <LaunchBand provider={target} mode={notice ? "signin" : mode} trio={notice ? noticeTrio(notice.warning) : undefined} className="h-32 sm:h-40" />}

        {notice && <SignInNoticePage warning={notice.warning} backLabel="Back" onBack={() => setNotice(null)} onContinue={() => { notice.go(); setNotice(null); }} />}

        <div className="contents" hidden={!!notice}>
        {handoff ? (
          <AgentHandoff
            handoff={{ kind, projectName, file: `${slug(projectName)}.zip`, site: wpSite, folders: kind === "wordpress" ? (pick.length ? pick : folders ?? []) : undefined }}
            ready={linuxReady || fixture}
            onBack={() => setHandoff(false)}
          />
        ) : (<>
        <DialogBody className="pt-5">
          <DialogHeader className="flex-row items-center gap-2 p-0 pr-6">
            <DialogTitle className="text-title">{add ? "Add a site" : "Publish"}</DialogTitle>
            <span className="max-w-48 truncate rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{projectName}</span>
            {fixture && <Badge variant="warn">fixture</Badge>}
            <DialogDescription className="sr-only">To your own account.</DialogDescription>
          </DialogHeader>

          {PRO_LIVE && ids.length !== targetsFor(kind).length && <NoveoTarget on={target === "noveo"} disabled={running && target !== "noveo"} host={targetOf("noveo").hostname(cleanName)} last={sites?.find((x) => x.provider === "noveo") && liveOf(sites.find((x) => x.provider === "noveo")!)} linked={!!sites?.some((x) => x.provider === "noveo" && x.updates === "change")} onChoose={() => choose("noveo")} />}
          {PRO_LIVE && ids.length !== targetsFor(kind).length && <p className="-mb-1.5 px-0.5 text-2xs text-muted-foreground">Or your own account</p>}
          <div role="radiogroup" aria-label="Target" className={cn("grid gap-1.5", COLS[ids.length] ?? "grid-cols-4")}>
            {ids.map((p) => {
              const on = target === p;
              const off = needsBridge(p) && reach.ok === false;
              const mine = sites?.filter((x) => x.provider === p) ?? [];
              return (
                <button type="button"
                  key={p}
                  role="radio"
                  aria-checked={on}
                  aria-label={targetOf(p).label}
                  disabled={running && !on}
                  onClick={() => choose(p)}
                  className={cn(
                    "relative flex flex-col items-center gap-1.5 rounded-lg border px-1 pt-3 pb-2.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40",
                    on ? "border-foreground/30 bg-accent/70" : "border-border/70 text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                  )}
                >
                  <Logo provider={p} className={cn("size-[18px]", on && "text-foreground")} />
                  <span className={cn("text-xs font-medium", on && "text-foreground")}>{targetOf(p).label}</span>
                  {/* A package's target says so where a built-in one has its blurb. */}
                  {deployTargets.get(p)?.origin.kind === "extension"
                    ? <Badge variant="muted" className="h-4 px-1 text-2xs font-normal" title={targetOf(p).blurb || undefined}>Extension</Badge>
                    : <span className="hidden text-2xs leading-none text-muted-foreground sm:block">{targetOf(p).blurb}</span>}
                  {off ? <Cable aria-label="Needs setup" className="absolute top-1.5 right-1.5 size-3 text-muted-foreground/70" /> : <TargetDot provider={p} sites={mine} />}
                </button>
              );
            })}
          </div>

          {otherRun && <Note>{otherRun} is deploying. This one can go when it's done.</Note>}

          {showRun && !zipDone ? (
            <>
              <RunPanel />
              {status === "done" && <SecurityLine projectId={pid} onSent={() => onOpenChange(false)} />}
            </>
          ) : held && security.report ? (
            <SecurityPanel report={security.report} />
          ) : blocked ? (
            <BridgePanel provider={target} />
          ) : checking ? (
            <div className="h-9" />
          ) : (
            <>
              {target === "noveo" && (account ? <NoveoAccountRow email={account.email} name={account.name} /> : <SignInPanel title="Sign in to host on Noveo" line="Your code, chats and keys stay in this browser. We keep your email and the sites you publish." />)}
              {t.liveSite && <WpLivePanel site={wpSite} folders={folders} pick={pick} onPick={setPick} />}
              {tokenTarget && (cred === undefined ? <div className="h-9" /> : cred ? <ConnectedRow provider={target as CredentialProvider} cred={cred} /> : <ConnectForm provider={target as CredentialProvider} id={CONNECT_FORM} onBusyChange={setConnecting} onNotice={(warning, go) => setNotice({ warning, go })} />)}
              {connected && !t.liveSite && (
                <div className="flex h-9 items-center rounded-md border bg-background pr-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
                  <Input
                    aria-label="Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => name && setName(cleanName)}
                    onKeyDown={(e) => e.key === "Enter" && deploy()}
                    spellCheck={false}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                  <span className="shrink-0 truncate font-mono text-2xs text-muted-foreground">{targetOf(target).hostname(cleanName, last, env).slice(cleanName.length)}</span>
                </div>
              )}
              {taken && <p className="text-xs text-destructive">Another site here uses that name. Pick another.</p>}
              {connected && hosting && (
                <div className="flex h-8 items-center gap-2.5 text-ui">
                  <span id="publish-env" className="flex-1">Environment</span>
                  <Segmented aria-labelledby="publish-env" size="sm" fill={false} value={env} onValueChange={chooseEnv} options={ENVS.map((e) => ({ value: e, label: ENV_LABEL[e] }))} />
                </div>
              )}
              {connected && hosting && <SyncRow env={env} on={updates === "change"} onChange={(on) => setUpdates(on ? "change" : env === "production" ? "click" : "turn")} />}
              {connected && hosting && <DatabaseRow projectId={pid} linuxReady={linuxReady && !fixture} fromSecrets={!!envLine?.includes("DATABASE_URL")} onChange={() => setEnvRev((n) => n + 1)} />}
              {connected && hosting && envLine && <p className="truncate text-xs text-muted-foreground" title={envLine}>{envLine}</p>}
              {connected && hosting && <SecurityLine projectId={pid} onSent={() => onOpenChange(false)} />}
              {last && <LastDeploy rec={last} />}
              {zipDone && <p className="text-center text-xs text-muted-foreground">Saved {t.hostname(cleanName)}</p>}
            </>
          )}
        </DialogBody>

        <DialogFooter className="flex-row justify-end">
          {!running && !held && (
            <Button variant="ghost" className="mr-auto text-muted-foreground" onClick={() => setHandoff(true)}>
              <Sparkles className="size-3.5" /> <span className="max-sm:hidden">Use your agent</span><span className="sm:hidden">Agent</span>
            </Button>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{running ? "Hide" : "Close"}</Button>
          {running && showRun ? (
            <Button variant="outline" onClick={cancelDeploy}><Square className="size-3 fill-current" /> Stop</Button>
          ) : held && security.report ? (
            <>
              <Button variant="outline" onClick={() => void deploy(true)}>Deploy anyway</Button>
              <FixButton findings={toFix(security.report.findings)} onSent={() => onOpenChange(false)} />
            </>
          ) : blocked ? (
            <Button onClick={() => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url: targetOf(target).api } }))}>
              <Cable className="size-3.5" /> Set up
            </Button>
          ) : target === "noveo" && !connected ? null : t.liveSite && !connected ? (
            <Button onClick={linkSite}><Link2 className="size-3.5" /> Link site</Button>
          ) : !connected && cred === null ? (
            <Button type="submit" form={CONNECT_FORM} disabled={connecting}>
              {connecting && <Spinner />} Connect
            </Button>
          ) : showRun && status === "error" && runError?.code === "drops" ? (
            <Button onClick={() => void deploy(false, true)}>Run it anyway</Button>
          ) : (
            <Button onClick={() => void deploy()} disabled={!connected || waitingLinux || checking || security.checking || noPick || taken || (running && !showRun)}>
              {waitingLinux || security.checking ? <Spinner /> : t.liveSite ? <Upload className="size-3.5" /> : <Rocket className="size-3.5" />}
              {waitingLinux ? "Starting Linux…" : security.checking ? "Checking…" : !t.host ? "Download" : showRun && status === "error" ? "Try again" : t.liveSite ? `Push ${pick.length} folder${pick.length === 1 ? "" : "s"}` : last || (showRun && status === "done") ? "Update" : "Publish"}
            </Button>
          )}
        </DialogFooter>
        </>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The target grid's columns, by how many targets the kind is offered. */
const COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" };

/** A host's mark in the grid: running, kept in sync, or live, for this project's sites there. */
function TargetDot({ provider, sites }: { provider: ProviderId; sites: Site[] }) {
  const status = useDeployRun((s) => (s.provider === provider ? s.status : "idle"));
  if (status === "running") return <Spinner className="absolute top-1.5 right-1.5 size-3 text-agent" />;
  if (sites.some((x) => x.updates === "change")) return <RefreshCw aria-label="Kept in sync" className="absolute top-1.5 right-1.5 size-3 text-ok" />;
  const last = sites.map(liveOf).filter(Boolean).sort((a, b) => b!.at - a!.at)[0];
  if (last) return <span className="absolute top-2 right-2 size-1.5 rounded-full bg-ok" title={`Live, ${ago(last.at)}`} />;
  return null;
}

/** Keep in sync for the site: it deploys after each change. Production can, with a warning. */
function SyncRow({ env, on, onChange }: { env: SiteEnv; on: boolean; onChange: (on: boolean) => void }) {
  const note = on && env === "production" ? "Visitors see every change" : on ? "Deploys after each change" : env === "production" ? "Updates on a click" : "Updates after each turn";
  return (
    <label className="flex h-8 cursor-pointer items-center gap-2.5 text-ui">
      <Switch checked={on} onCheckedChange={onChange} />
      <span className="shrink-0">Keep in sync</span>
      <span className="flex-1" />
      <span className={cn("min-w-0 truncate text-xs text-muted-foreground", on && env === "production" && "text-warn-text")}>{note}</span>
    </label>
  );
}

/** The host of a Postgres URL, to show instead of the URL (which holds the password). */
function dbHost(url: string) {
  try { return new URL(url.replace(/^postgres(ql)?:/, "http:")).hostname; } catch { return "Postgres"; }
}

/**
 * The live site's database (packages/guest/skills/database): here the app uses the local PGlite
 * (src/db/guestDb.ts), live it uses this URL, set as DATABASE_URL on the host. It's kept with
 * the deploy tokens, not the project's secrets, so next dev here stays on the local database.
 * Shown once the app has a database. A DATABASE_URL in the project's secrets wins over it
 * (src/deploy/envVars.ts).
 */
function DatabaseRow({ projectId, linuxReady, fromSecrets, onChange }: { projectId: string; linuxReady: boolean; fromSecrets: boolean; onChange: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [uses, setUses] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void projectSecrets.get(projectId).then((s) => live && setUrl(s.databaseUrl ?? null), () => live && setUrl(null));
    return () => { live = false; };
  }, [projectId]);
  useEffect(() => {
    if (!linuxReady) return;
    let live = true;
    void exec("test -f lib/db.js", 10_000).then((r) => live && setUses(r.code === 0), () => {});
    return () => { live = false; };
  }, [projectId, linuxReady]);

  // With no URL here, a DATABASE_URL in the project's secrets (a connected Neon) is the one sent.
  if (url === undefined || (!url && !editing && (!uses || fromSecrets))) return null;
  const save = async (next: string | null) => {
    const v = next?.trim() ?? "";
    if (v && !/^postgres(ql)?:\/\/\S+$/.test(v)) { setError("That isn't a Postgres URL."); return; }
    await projectSecrets.set(projectId, { databaseUrl: v || undefined });
    setUrl(v || null);
    setEditing(false);
    setDraft("");
    setError(null);
    onChange();
  };

  if (editing) {
    return (
      <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); void save(draft); }}>
        <div className="flex gap-2">
          <Input
            aria-label="Database URL"
            type="password"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            placeholder="postgres://…"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <Button type="submit" variant="outline" disabled={!draft.trim()}>Save</Button>
          <Button type="button" variant="ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : <p className="text-xs text-muted-foreground">Neon, Supabase or any Postgres. It stays in this browser.</p>}
      </form>
    );
  }
  return (
    <div className="flex h-8 items-center gap-2.5 text-ui">
      <Database className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0">Database</span>
      <span className="flex-1" />
      {url ? (
        <>
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{dbHost(url)}</span>
          <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => setEditing(true)}>Change</Button>
          <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => void save(null)}>Remove</Button>
        </>
      ) : (
        <>
          <span className="min-w-0 truncate text-xs text-warn">Needed for the live site</span>
          <Button size="xs" variant="outline" className="shrink-0" onClick={() => setEditing(true)}>Add URL</Button>
        </>
      )}
    </div>
  );
}

/**
 * A target whose API answers servers only, before the extension or a Relay is there to call it.
 * The band above draws the route (launchField.ts "bridge"); this says it in words, and that a
 * running Relay is picked up on its own (useReachBlocked pairs it).
 */
function BridgePanel({ provider }: { provider: ProviderId }) {
  const label = targetOf(provider).label;
  return (
    <div className="space-y-2.5 rounded-lg border px-3.5 py-3">
      <div className="space-y-1">
        <p className="text-ui font-medium">Send it through your computer</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {label}'s API doesn't answer browser tabs.{" "}
          {EXTENSION_OFFERED
            ? "Noveo Relay, a small menu bar app, or the Noveo Network extension sends the deploy from your own computer instead."
            : "Noveo Relay, a small menu bar app, sends the deploy from your own computer instead."}{" "}
          Nothing goes through our servers.
        </p>
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner className="size-3" /> {EXTENSION_OFFERED ? "Looking for either one" : "Looking for Noveo Relay"}. It connects as soon as it's running.
      </p>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-md bg-warn/10 px-3 py-2 text-xs">
      <CircleAlert className="size-3.5 shrink-0 text-warn" />
      {children}
    </p>
  );
}

function LastDeploy({ rec }: { rec: DeployRecord }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <StatusDot tone="ok" />
      <a href={rec.url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-mono text-foreground underline-offset-2 hover:underline">
        {rec.url.replace(/^https:\/\//, "")}
      </a>
      <span className="shrink-0 text-muted-foreground">{ago(rec.at)}</span>
      <span className="flex-1" />
      <CopyButton text={rec.url} />
      {rec.dashboard && <DashboardLink href={rec.dashboard} provider={rec.provider} />}
    </div>
  );
}

function DashboardLink({ href, provider }: { href: string; provider: ProviderId }) {
  return (
    <Button asChild size="icon-xs" variant="ghost" className="text-muted-foreground">
      <a href={href} target="_blank" rel="noreferrer" aria-label={`Open in ${targetOf(provider).label}`} title={`Open in ${targetOf(provider).label}`}>
        <LayoutDashboard className="size-3.5" />
      </a>
    </Button>
  );
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size={label ? "default" : "icon-xs"}
      variant={label ? "outline" : "ghost"}
      aria-label="Copy link"
      className={cn(!label && "text-muted-foreground")}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}
    >
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      {label && (done ? "Copied" : label)}
    </Button>
  );
}

/** A run: phase and progress (the log on demand), then the URL, or what went wrong. */
function RunPanel() {
  const status = useDeployRun((s) => s.status);
  const lines = useDeployRun((s) => s.lines);
  const phase = useDeployRun((s) => s.phase);
  const fraction = useDeployRun((s) => s.fraction);
  const startedAt = useDeployRun((s) => s.startedAt);
  const result = useDeployRun((s) => s.result);
  const provider = useDeployRun((s) => s.provider);
  const error = useDeployRun((s) => s.error);
  const [showLog, setShowLog] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (status !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [status]);
  // A failed run opens its log.
  const [statusSeen, setStatusSeen] = useState<typeof status | null>(null);
  if (status !== statusSeen) { setStatusSeen(status); if (status === "error") setShowLog(true); }
  const end = status === "running" ? now : (startedAt ?? now) + (lines.at(-1)?.t ?? 0);
  const elapsed = startedAt ? Math.round((end - startedAt) / 1000) : 0;
  const lastLine = [...lines].reverse().find((l) => l.level !== "step")?.text ?? "";

  return (
    <div className="space-y-3">
      {status === "done" && result && (
        <div className="flex flex-col items-center gap-3 py-1 text-center">
          <div className="text-xs text-muted-foreground">Live in {elapsed} s</div>
          <a href={result.url} target="_blank" rel="noreferrer" className="max-w-full truncate font-mono text-heading font-medium tracking-tight underline-offset-4 hover:underline sm:text-xl">
            {result.url.replace(/^https:\/\//, "")}
          </a>
          <div className="flex flex-wrap justify-center gap-2">
            {result.dashboard && provider && (
              <Button asChild variant="ghost">
                <a href={result.dashboard} target="_blank" rel="noreferrer"><LayoutDashboard className="size-3.5" /> {targetOf(provider).label}</a>
              </Button>
            )}
            <CopyButton text={result.url} label="Copy" />
            <Button asChild>
              <a href={result.url} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open</a>
            </Button>
          </div>
        </div>
      )}

      {status === "error" && error && (
        <div className="space-y-0.5 text-center text-ui">
          <p className="text-destructive">{error.message}</p>
          {error.hint && <p className="text-xs break-words text-muted-foreground"><Linkified text={error.hint} /></p>}
        </div>
      )}

      {status === "running" && (
        <div className="space-y-2">
          <div className="flex items-baseline gap-2 text-ui">
            <span className="shrink-0 font-medium">{phase || "Working"}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">{lastLine}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{elapsed} s</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            {fraction === null ? (
              <>
                <style>{"@keyframes v0id-deploy-slide{from{transform:translateX(-100%)}to{transform:translateX(260%)}}@media (prefers-reduced-motion:reduce){.v0id-deploy-slide{animation:none!important;width:100%!important;opacity:.4}}"}</style>
                <div className="v0id-deploy-slide h-full w-2/5 rounded-full bg-agent" style={{ animation: "v0id-deploy-slide 1.3s cubic-bezier(.4,0,.2,1) infinite" }} />
              </>
            ) : (
              <div className="h-full rounded-full bg-agent transition-[width] duration-300" style={{ width: `${Math.max(4, Math.round(fraction * 100))}%` }} />
            )}
          </div>
        </div>
      )}

      <div>
        <div className="flex h-6 items-center">
          <button type="button" onClick={() => setShowLog((s) => !s)} aria-expanded={showLog} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className={cn("size-3.5 transition-transform", !showLog && "-rotate-90")} />
            Log
            <span className="tabular-nums opacity-60">{lines.length}</span>
          </button>
          <span className="flex-1" />
          {showLog && status !== "running" && lines.length > 0 && <CopyLog lines={lines} />}
        </div>
        {showLog && <LogView lines={lines} />}
      </div>
    </div>
  );
}

function CopyLog({ lines }: { lines: LogLine[] }) {
  const [done, setDone] = useState(false);
  const text = () => lines.map((l) => `${(l.t / 1000).toFixed(1).padStart(6)}  ${l.text}`).join("\n");
  return (
    <button type="button"
      onClick={() => void navigator.clipboard?.writeText(text()).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}
      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
    >
      {done ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
      {done ? "Copied" : "Copy log"}
    </button>
  );
}

const TONE: Record<LogLine["level"], string> = {
  info: "text-foreground/80",
  step: "text-foreground",
  build: "text-muted-foreground",
  warn: "text-warn",
  error: "text-destructive",
  ok: "text-ok",
};

function LogView({ lines }: { lines: LogLine[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <div
      ref={ref}
      onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
      className="mt-2 h-44 overflow-y-auto rounded-lg border bg-term-bg px-3 py-2 font-mono text-2xs leading-[1.6]"
    >
      {lines.slice(-1500).map((l, i) => (
        <div key={i} className="flex gap-3">
          <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground/50 select-none">{(l.t / 1000).toFixed(1)}</span>
          <span className={cn("min-w-0 break-words whitespace-pre-wrap", TONE[l.level])}>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Text with its URLs as links (a provider's "full log" link in an error hint). */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https:\/\/\S+)/).map((part, i) =>
        part.startsWith("https://") ? (
          <TextLink key={i} href={part} target="_blank" rel="noreferrer">{part.replace(/^https:\/\//, "")}</TextLink>
        ) : (
          part
        ),
      )}
    </>
  );
}
