// Publish: one question per screen, each under the points band (./LaunchBand). Where should your
// app live (every host this kind of project can go to, Vercel or the WordPress site first, the
// rest and the downloads below it), sign in (a host's sign-in or token and its team, Noveo Relay
// for the hosts that need it, or linking a WordPress site), the address (the whole link, with who
// sees it, automatic updates and the database under More settings), then putting it online in
// plain steps and "Your app is live". `add` makes another site beside the ones there are; `test`
// adds a test link on the live site's host; `resume` publishes a site whose host needs signing in
// (or the Relay) again. Handing the project to your own coding agent starts from the first step.
import { useEffect, useState } from "react";
import Cable from "lucide-react/icons/cable";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import Copy from "lucide-react/icons/copy";
import Download from "lucide-react/icons/download";
import ExternalLink from "lucide-react/icons/external-link";
import Link2 from "lucide-react/icons/link-2";
import QrCode from "lucide-react/icons/qr-code";
import Sparkles from "lucide-react/icons/sparkles";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { PRO_LIVE, useAccount } from "@/account/session";
import { cancelDeploy, nameFor, needsBridge, publishSite, runDownload, targetOf, useDeployRun } from "@/deploy";
import { useDeployEnvNames } from "@/deploy/env";
import { envSummary } from "@/deploy/envVars";
import { useReachBlocked } from "@/deploy/reach";
import { defaultUpdates, ENV_LABEL, ENVS, liveOf, newSite, nextEnv } from "@/deploy/sites";
import { slug } from "@/deploy/source";
import { fixtureMode, type RunState } from "@/deploy/state";
import { projectPrefs, type CredentialProvider } from "@/deploy/store";
import { deployTargets, targetsFor } from "@/deploy/targets";
import type { ProviderId, Site, SiteEnv } from "@/deploy/types";
import { useProjectSites } from "@/deploy/useSites";
import { RELAY_EVENT } from "@/relay";
import { waiveSecurity } from "@/security/store";
import { send, useFactory } from "@/ui/factory";
import type { OAuthWarning } from "@/ui/oauth";
import { cn } from "@/ui/utils";
import { openWpDialog } from "@/wp/dialogs";
import { SignInPanel } from "../account/SignInPanel";
import { FixButton, SecurityLine, SecurityPanel, toFix, useSecurityGate } from "../security/Security";
import { noticeTrio, SignInNoticePage } from "../SignInNotice";
import { AgentHandoff } from "./AgentHandoff";
import { ConnectedRow, ConnectForm, useCredential } from "./Connect";
import { LaunchBand } from "./LaunchBand";
import { Logo } from "./Logo";
import { HumanCheck, useHumanGate } from "./HumanCheck";
import { NoveoAccountRow } from "./NoveoTarget";
import { BridgePanel, DatabaseRow } from "./publishRows";
import { Qr } from "./SitesCard";
import { connectTrio } from "./trio";
import { VercelSignIn } from "./VercelSignIn";
import { useCodeFolders, WpLivePanel } from "./WpLivePanel";

type Step = "where" | "connect" | "address" | "running" | "live" | "handoff";
const TOKEN_FORM = "wizard-token";

/** Each built-in host in a line a beginner reads; a package's host says its own blurb. */
const LINE: Partial<Record<ProviderId, string>> = {
  vercel: "Free, and runs everything this app uses.",
  noveo: "No other account. Lives at yourname.noveo.site.",
  cloudflare: "Free to start, on Cloudflare's network.",
  railway: "A Node server of your own on Railway.",
  zip: "The code as a .zip, to run or host yourself.",
  "wp-live": "Your plugin and theme folders go to your own site.",
  "wp-zip": "Your site's wp-content as a .zip.",
};

/** A non-production site's name on a host that needs one per site: "my-app-test". */
const envName = (base: string, env: SiteEnv, max: number) => (env === "production" ? base : slug(`${base}-${env === "development" ? "dev" : "test"}`, max));

/** The four plain steps of a run, from the deployer's phase (src/deploy: "Reading files", "Building on Vercel"…). */
function stepOf(phase: string): number {
  if (/check/i.test(phase)) return 3;
  if (/build|migrat|deploy|promot|push/i.test(phase)) return 2;
  return 1;
}

export function PublishWizard({ open, onOpenChange, add = false, test = false, resume = null }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Another site beside the ones there are. */
  add?: boolean;
  /** A test link beside the live site. */
  test?: boolean;
  /** A site whose host needs signing in (or the Relay) again before it updates. */
  resume?: Site | null;
}) {
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const projects = useFactory((s) => s.projects);
  const project = projects.find((p) => p.id === projectId);
  const projectName = project?.name ?? "My app";
  const kind = project?.kind ?? "next";
  const wpSite = project?.wp?.site;
  const fixture = fixtureMode();
  const linuxReady = useFactory((s) => s.linuxReady) || fixture;
  const { sites } = useProjectSites(open ? projectId : null);
  const live = sites?.find((s) => s.env === "production");

  // Every host this kind can go to, Vercel (or the WordPress site) first, downloads last.
  const ids = targetsFor(kind).filter((p) => PRO_LIVE || !targetOf(p).own).sort((a, b) => rank(a) - rank(b));
  const first = ids[0] ?? "zip";

  const [step, setStep] = useState<Step>("where");
  const [host, setHost] = useState<ProviderId>(first);
  const [name, setName] = useState("");
  const [env, setEnv] = useState<SiteEnv>("production");
  const [updates, setUpdates] = useState<Site["updates"]>("click");
  // The site this publishes: one made here or resumed, or null before it's made.
  const [siteId, setSiteId] = useState<string | null>(null);
  const [token, setToken] = useState(false);
  const [qr, setQr] = useState(false);
  const [more, setMore] = useState(false);
  const [envRev, setEnvRev] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // An unofficial sign-in's notice, as a step of its own (SignInNotice.tsx); `go` starts it.
  const [notice, setNotice] = useState<{ warning: OAuthWarning; go: () => void } | null>(null);

  // A run that ends moves the screen on; its result stays on the run state.
  const [seen, setSeen] = useState<RunState["status"] | null>(null);
  const runStatus = useDeployRun((s) => s.status);
  const runProject = useDeployRun((s) => s.projectId);
  const runSite = useDeployRun((s) => s.siteId);

  /** A new site's name on `h` in `e`: Vercel's test link shares the live site's project (its own alias). */
  const nameForNew = (h: ProviderId, e: SiteEnv) => {
    const same = sites?.find((x) => x.provider === h && x.env === "production");
    if (h === "vercel" && same) return same.name;
    return envName(same?.name ?? nameFor(h, projectName), e, targetOf(h).nameMax);
  };

  // Set up each time it opens, once the project's sites are read: the run in progress, a site to
  // resume, a test link to add, or the first question.
  const openKey = open && sites ? `${projectId}:${add}:${test}:${resume?.id ?? ""}` : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (openKey && sites) {
      setToken(false); setQr(false); setMore(false); setNotice(null); setDownloading(false); setSeen(null);
      const running = runStatus === "running" && runProject === projectId && runSite ? sites.find((x) => x.id === runSite) : undefined;
      const site = running ?? resume;
      if (site) {
        setHost(site.provider); setName(site.name); setEnv(site.env); setUpdates(site.updates); setSiteId(site.id);
        setStep(running ? "running" : "connect");
      } else {
        const e: SiteEnv = test ? "preview" : sites.length ? nextEnv(sites) : "production";
        const h = test && live ? live.provider : first;
        setHost(h); setEnv(e); setUpdates(defaultUpdates(e)); setSiteId(null);
        setName(nameForNew(h, e));
        setStep(test ? "address" : "where");
      }
    }
  }

  const t = targetOf(host);
  // A saved token, for the hosts that take one (Noveo hosting and a live site have their own account).
  const tokenHost = t.needsAccount && !t.account;
  const cred = useCredential((tokenHost ? host : "vercel") as CredentialProvider);
  const account = useAccount((s) => s.user);
  const connected = !t.needsAccount || (host === "noveo" ? !!account : t.liveSite ? !!wpSite : !!cred);
  // Cloudflare and Railway answer servers only; the extension or a Relay carries the calls.
  const bridge = needsBridge(host);
  const reach = useReachBlocked(open && bridge, open && bridge && step === "connect");
  const blocked = bridge && reach.ok === false;
  const ready = connected && (!bridge || reach.ok === true);
  // A host serves the app at a link; a live site is the person's own; a download is neither.
  const hosting = t.host && !t.liveSite;
  const testing = env !== "production";

  const run = useDeployRun((s) => (siteId && s.siteId === siteId && s.projectId === projectId ? s : null));
  if (step === "running" && run && run.status !== seen) {
    setSeen(run.status);
    if (run.status === "done") setStep("live");
  }
  const otherRun = runStatus === "running" && runProject !== projectId ? projects.find((p) => p.id === runProject)?.name ?? "Another project" : null;

  const security = useSecurityGate(projectId, open && step === "address" && hosting);
  // A free account's first publish of a new noveo.site name passes Turnstile first (./HumanCheck).
  const gate = useHumanGate(open && step === "address" && host === "noveo" && !!account && !fixture);
  const [human, setHuman] = useState<string | null>(null);
  // A WordPress project pushes the folders ticked here (src/deploy/wordpress.ts).
  const folders = useCodeFolders(open && kind === "wordpress" && linuxReady);
  const [pick, setPick] = useState<string[]>([]);
  const [pickFrom, setPickFrom] = useState<unknown>(null);
  if (folders && pickFrom !== folders) {
    setPickFrom(folders);
    const own = project?.wp?.slug ? folders.filter((f) => f === `plugins/${project.wp!.slug}` || f === `themes/${project.wp!.slug}`) : [];
    setPick(own.length ? own : folders);
  }
  const envLine = envSummary(useDeployEnvNames(open && hosting ? projectId : null, `${envRev}:${run?.status ?? ""}`, { id: siteId ?? "new", env }));

  const clean = slug(name || projectName, t.nameMax);
  const lastRec = siteId ? sites?.find((s) => s.id === siteId) : undefined;
  const link = t.liveSite ? (wpSite ?? "") : `https://${t.hostname(clean, lastRec && liveOf(lastRec), env)}`;
  // A second site under a name another site uses, on a host where names are one site each.
  const taken = !siteId && host !== "vercel" && !t.liveSite && !!sites?.some((x) => x.provider === host && x.name === clean);
  const checkSiteKey = host === "noveo" && gate?.siteKey && !gate.names.has(clean) ? gate.siteKey : null;
  const gateLoading = host === "noveo" && !!account && !fixture && gate === null;

  const choose = (h: ProviderId) => { setHost(h); setNotice(null); setToken(false); setName(nameForNew(h, env)); };
  const next = async () => {
    if (!t.host) {
      // A download: no site, no address. It saves where the browser saves.
      setDownloading(true);
      const out = await runDownload(host, { projectId, projectName }).catch(() => null);
      setDownloading(false);
      if (out) { toast.success(`Saved ${t.hostname(clean)}`); onOpenChange(false); } else toast.error("Couldn't make the download", { description: "Try again." });
      return;
    }
    setStep(ready ? "address" : "connect");
  };
  const go = async (anyway = false) => {
    if (anyway) waiveSecurity();
    else if (hosting && !fixture && !(await security.pass())) return;
    if (!t.liveSite) setName(clean);
    let id = siteId ?? "";
    if (siteId) {
      await projectPrefs.patchSite(projectId, siteId, (s) => ({ ...s, name: t.liveSite ? s.name : clean, env, updates }));
    } else {
      await projectPrefs.patchSites(projectId, (list) => {
        const made = { ...newSite({ provider: host, name: t.liveSite ? (project?.wp?.slug ?? clean) : clean, env, sites: list }), updates };
        id = made.id;
        return [...list, made];
      });
      setSiteId(id);
    }
    setSeen(null);
    setStep("running");
    // A token passes once: the next try shows the check again.
    const token = checkSiteKey ? human : null;
    setHuman(null);
    void publishSite(projectId, id, { projectName, ...(t.liveSite ? { pick } : {}), ...(token ? { human: token } : {}) });
  };
  const again = (allowDrops: boolean) => { setSeen(null); void publishSite(projectId, siteId!, { projectName, allowDrops, ...(t.liveSite ? { pick } : {}) }); };
  const askFx = async () => {
    const why = await send(`Publishing to ${t.label} failed: ${run?.error?.message ?? "unknown error"}${run?.error?.hint ? `\n${run.error.hint}` : ""}\n\nFind out why from the app's code and build, fix it, then tell me to publish again.`, [], []);
    if (why) toast.error(why);
    else onOpenChange(false);
  };

  const failed = step === "running" && run?.status === "error";
  const drops = failed && run?.error?.code === "drops";
  // The Turnstile check didn't pass (or expired): it shows again on the address step.
  const humanFailed = failed && run?.error?.code === "human";
  const signingIn = step === "connect" && !blocked;
  const bandMode = notice ? "signin" : step === "connect" ? (blocked ? "bridge" : "signin") : step === "running" ? (failed ? "error" : "launch") : step === "live" ? "done" : "idle";
  const trio = notice ? noticeTrio(notice.warning) : signingIn ? connectTrio(t) : undefined;
  const result = run?.result?.url ?? (lastRec && liveOf(lastRec)?.url) ?? link;
  const stepNo = step === "where" ? 1 : step === "connect" ? 2 : 3;
  const showSteps = (step === "where" || step === "connect" || step === "address") && !test && !resume && !notice;
  const waitingLinux = !linuxReady;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        {open && <LaunchBand provider={host} mode={bandMode} trio={trio} className="h-28 sm:h-32" />}
        {showSteps && (
          <div className="flex items-center gap-2.5 px-6 pt-1">
            <div className="flex flex-1 gap-1">{[1, 2, 3].map((n) => <span key={n} className={cn("h-0.5 flex-1 rounded-full", n <= stepNo ? "bg-foreground" : "bg-border")} />)}</div>
            {fixture && <Badge variant="warn">fixture</Badge>}
            <span className="text-xs text-muted-foreground">Step {stepNo} of 3</span>
          </div>
        )}

        {notice && <SignInNoticePage warning={notice.warning} backLabel="Back" onBack={() => setNotice(null)} onContinue={() => { notice.go(); setNotice(null); }} />}

        <div className="contents" hidden={!!notice}>
        {!openedFor ? (
          <div className="h-72" />
        ) : step === "where" ? (
          <>
            <DialogBody className="space-y-4 pt-3">
              <DialogHeader className="p-0">
                <DialogTitle className="text-heading">{sites?.length ? "Where should it go?" : "Where should your app live?"}</DialogTitle>
                <DialogDescription className="text-ui">{sites?.length ? "Another place for this project, beside the ones it has." : "It gets a link anyone can open. You can add more places later."}</DialogDescription>
              </DialogHeader>
              <div role="radiogroup" aria-label="Where it goes" className="-mx-1 max-h-[44dvh] space-y-1.5 overflow-y-auto px-1 py-0.5">
                {ids.map((id, i) => {
                  const tt = targetOf(id);
                  const ext = deployTargets.get(id)?.origin.kind === "extension";
                  const best = i === 0 && (id === "vercel" || id === "wp-live");
                  const badge = best ? "Recommended" : tt.own ? "Free" : ext ? "Extension" : needsBridge(id) ? "Needs Relay" : null;
                  return <Choice key={id} on={host === id} onClick={() => choose(id)} provider={id} title={tt.host ? tt.label : downloadTitle(id)} badge={badge} good={best} line={(!ext && LINE[id]) || tt.blurb} />;
                })}
              </div>
              {otherRun && <Note>{otherRun} is publishing. This one can go when it's done.</Note>}
            </DialogBody>
            <DialogFooter className="flex-row justify-end">
              <Button variant="ghost" className="mr-auto text-muted-foreground" onClick={() => setStep("handoff")}><Sparkles className="size-3.5" /> Use your agent</Button>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => void next()} disabled={downloading || (!t.host && (waitingLinux || runStatus === "running"))}>
                {downloading || (!t.host && waitingLinux) ? <Spinner /> : !t.host ? <Download className="size-3.5" /> : null}
                {downloading ? "Packing…" : !t.host ? (waitingLinux ? "Starting Linux…" : "Download") : "Continue"}
              </Button>
            </DialogFooter>
          </>
        ) : step === "connect" ? (
          <>
            <DialogBody className="space-y-4 pt-3">
              {blocked ? (
                <BridgePanel provider={host} />
              ) : bridge && reach.ok === undefined ? (
                <div className="flex h-24 items-center justify-center"><Spinner className="text-muted-foreground" /></div>
              ) : (
                <>
                  <DialogHeader className="p-0">
                    <DialogTitle className="text-heading">{t.liveSite ? "Link your WordPress site" : connected ? `Signed in to ${t.label}` : `Sign in to ${t.label}`}</DialogTitle>
                    <DialogDescription className="text-ui leading-relaxed">
                      {resume && !connected ? `${t.label} needs you to sign in again before ${resume.name} can update.` :
                        t.liveSite ? (wpSite ? "Your folders go straight to it." : "Install the Noveo Connect plugin on your site and link it here. Your folders go straight to it.") :
                        host === "noveo" ? "Free with a Noveo account. Your site gets a small Made with Noveo link." :
                        connected ? "It goes on this account. Pick a team if you have more than one." :
                        `Your app goes on your own ${t.label} account, so it stays yours.${host === "vercel" ? " It takes a few seconds, and makes a free account if you need one." : ""}`}
                    </DialogDescription>
                  </DialogHeader>
                  {t.liveSite ? (
                    wpSite && <div className="flex items-center gap-2.5 rounded-lg border bg-surface px-3.5 py-2.5"><Logo provider={host} className="size-3.5 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate font-mono text-xs">{wpSite}</span></div>
                  ) : host === "noveo" ? (
                    account ? <NoveoAccountRow email={account.email} name={account.name} /> : <SignInPanel title="Sign in to Noveo" line="Your code, chats and keys stay in this browser. We keep your email and the sites you publish." />
                  ) : !tokenHost ? null : cred === undefined ? (
                    <div className="h-9" />
                  ) : cred ? (
                    <ConnectedRow provider={host as CredentialProvider} cred={cred} />
                  ) : host === "vercel" && !token ? (
                    <div className="space-y-2.5">
                      <VercelSignIn primary />
                      <p className="text-center text-xs text-muted-foreground">Noveo never sees your password. Sign out any time in Settings.</p>
                      <button type="button" onClick={() => setToken(true)} className="mx-auto block text-ui text-muted-foreground hover:text-foreground">Use a token instead</button>
                    </div>
                  ) : (
                    <ConnectForm provider={host as CredentialProvider} id={TOKEN_FORM} onBusyChange={setConnecting} onNotice={(warning, go) => setNotice({ warning, go })} />
                  )}
                </>
              )}
            </DialogBody>
            <DialogFooter className="flex-row justify-between">
              <Button variant="ghost" onClick={() => (resume ? onOpenChange(false) : setStep("where"))}>{resume ? "Cancel" : "Back"}</Button>
              {blocked ? (
                <Button onClick={() => window.dispatchEvent(new CustomEvent(RELAY_EVENT, { detail: { url: t.api } }))}><Cable className="size-3.5" /> Set up</Button>
              ) : t.liveSite && !wpSite ? (
                <Button onClick={() => { onOpenChange(false); openWpDialog({ kind: "connect", newProject: false }); }}><Link2 className="size-3.5" /> Link site</Button>
              ) : !connected && tokenHost && cred === null && (host !== "vercel" || token) ? (
                <Button type="submit" form={TOKEN_FORM} disabled={connecting}>{connecting && <Spinner />} Connect</Button>
              ) : (
                <Button disabled={!ready} onClick={() => setStep("address")}>Continue</Button>
              )}
            </DialogFooter>
          </>
        ) : step === "address" ? (
          <>
            <DialogBody className="space-y-4 pt-3">
              <DialogHeader className="p-0">
                <DialogTitle className="text-heading">{t.liveSite ? "What goes to your site?" : test ? "Add a test link" : resume ? `Update ${resume.name}` : "Pick your address"}</DialogTitle>
                <DialogDescription className="text-ui leading-relaxed">
                  {t.liveSite ? "Each folder replaces the live copy, which your site keeps first. Posts and settings stay as they are." :
                    testing ? "A link with your latest changes, for you and the people you send it to. The live site stays as it is until you put a version live." :
                    "This is the link you'll share. You can use your own domain later."}
                </DialogDescription>
              </DialogHeader>
              {hosting && security.blocked && security.report ? (
                <div className="space-y-3">
                  <SecurityPanel report={security.report} />
                  <div className="flex flex-wrap gap-2">
                    <FixButton findings={toFix(security.report.findings)} onSent={() => onOpenChange(false)} />
                    <Button variant="ghost" onClick={() => void go(true)}>Put it online anyway</Button>
                  </div>
                </div>
              ) : t.liveSite ? (
                <WpLivePanel site={wpSite} folders={folders} pick={pick} onPick={setPick} />
              ) : (
                <>
                  {!(testing && host === "vercel" && live?.provider === "vercel") && (
                    <div className="space-y-1.5">
                      <label htmlFor="wizard-name" className="text-xs text-muted-foreground">Name</label>
                      <Input id="wizard-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name && setName(clean)} onKeyDown={(e) => e.key === "Enter" && !taken && void go()} spellCheck={false} autoFocus className="h-10 text-sm" />
                    </div>
                  )}
                  <div className="flex items-center gap-2.5 rounded-lg border bg-surface px-3.5 py-2.5">
                    <Logo provider={host} className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{link}</span>
                  </div>
                  {taken && <p className="text-xs text-destructive">Another site here uses that name. Pick another.</p>}
                  {checkSiteKey && !taken && <HumanCheck siteKey={checkSiteKey} onToken={setHuman} />}
                  <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="flex items-center gap-1.5 text-ui text-muted-foreground hover:text-foreground">
                    <ChevronRight className={cn("size-3.5 transition-transform", more && "rotate-90")} /> More settings
                  </button>
                  {more && (
                    <div className="space-y-2 rounded-lg border p-3">
                      <div className="flex h-8 items-center gap-2.5 text-ui">
                        <span id="wizard-env" className="flex-1">Who sees it</span>
                        <Segmented aria-labelledby="wizard-env" size="sm" fill={false} value={env} onValueChange={(e: SiteEnv) => { setEnv(e); setUpdates((u) => (u === "change" && e === "production" ? "click" : u === "click" && e !== "production" ? defaultUpdates(e) : u)); if (!siteId) setName(nameForNew(host, e)); }} options={ENVS.map((e) => ({ value: e, label: ENV_LABEL[e] }))} />
                      </div>
                      <label className="flex h-8 cursor-pointer items-center gap-2.5 text-ui">
                        <Switch checked={updates === "change"} onCheckedChange={(on) => setUpdates(on ? "change" : env === "production" ? "click" : "turn")} />
                        <span className="shrink-0">Update automatically</span>
                        <span className="flex-1" />
                        <span className={cn("min-w-0 truncate text-xs text-muted-foreground", updates === "change" && env === "production" && "text-warn-text")}>
                          {updates === "change" ? (env === "production" ? "Visitors see every change" : "After each change") : env === "production" ? "When you click Update" : "After each turn"}
                        </span>
                      </label>
                      <DatabaseRow projectId={projectId} linuxReady={linuxReady && !fixture} fromSecrets={!!envLine?.includes("DATABASE_URL")} onChange={() => setEnvRev((n) => n + 1)} />
                      {envLine && <p className="truncate text-xs text-muted-foreground" title={envLine}>{envLine}</p>}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">{host === "vercel" && !testing ? "If someone else has this name, Vercel picks one close to it. " : ""}We check your app for problems before it goes online.</p>
                </>
              )}
              {otherRun && <Note>{otherRun} is publishing. This one can go when it's done.</Note>}
            </DialogBody>
            <DialogFooter className="flex-row justify-between">
              {test || resume ? <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button> : <Button variant="ghost" onClick={() => setStep(ready && host !== "noveo" && !tokenHost && !t.liveSite ? "where" : "connect")}>Back</Button>}
              {!(hosting && security.blocked) && (
                <Button onClick={() => void go()} disabled={waitingLinux || !!otherRun || (hosting && security.checking) || (!t.liveSite && (!clean || taken)) || (!!t.liveSite && !pick.length) || gateLoading || (!!checkSiteKey && !human)}>
                  {(waitingLinux || (hosting && security.checking)) && <Spinner />}
                  {waitingLinux ? "Starting Linux…" : hosting && security.checking ? "Checking…" : t.liveSite ? `Push ${pick.length} folder${pick.length === 1 ? "" : "s"}` : test ? "Make the test link" : lastRec && liveOf(lastRec) ? "Update" : "Put it online"}
                </Button>
              )}
            </DialogFooter>
          </>
        ) : step === "running" ? (
          <>
            <DialogBody className="space-y-3 pt-3">
              <DialogHeader className="p-0">
                <DialogTitle className="text-heading">{drops ? "This update deletes data" : failed ? "That didn't go online" : t.liveSite ? "Sending it to your site" : testing ? "Making your link" : "Putting your app online"}</DialogTitle>
                {failed && run?.error && <DialogDescription className="text-ui leading-relaxed">{run.error.message}{run.error.hint ? ` ${run.error.hint}` : ""}</DialogDescription>}
              </DialogHeader>
              {!failed && <Steps phase={run?.phase ?? ""} fraction={run?.fraction ?? null} host={t.liveSite ? "Your site" : t.label} building={!t.liveSite} />}
              {run && run.lines.length > 0 && (
                <details className="text-xs text-muted-foreground" open={(failed && !drops) || undefined}>
                  <summary className="cursor-pointer select-none hover:text-foreground">Details</summary>
                  <pre className="mt-2 max-h-40 overflow-y-auto rounded-lg border bg-term-bg p-2.5 font-mono text-2xs leading-relaxed whitespace-pre-wrap">{run.lines.slice(-300).map((l) => l.text).join("\n")}</pre>
                </details>
              )}
            </DialogBody>
            <DialogFooter className="flex-row items-center justify-end">
              {failed ? (
                <>
                  <Button variant="ghost" onClick={() => setStep("address")}>Back</Button>
                  {drops ? (
                    <Button variant="destructive" onClick={() => again(true)}>Delete and go on</Button>
                  ) : humanFailed ? (
                    <Button onClick={() => setStep("address")}>Check again</Button>
                  ) : (
                    <>
                      <Button variant="outline" onClick={() => void askFx()}>Ask fx to fix it</Button>
                      <Button onClick={() => again(false)}>Try again</Button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span className="mr-auto text-xs text-muted-foreground max-sm:hidden">Close this any time; we'll let you know.</span>
                  <Button variant="ghost" onClick={cancelDeploy}>Stop</Button>
                  <Button variant="outline" onClick={() => onOpenChange(false)}>Hide</Button>
                </>
              )}
            </DialogFooter>
          </>
        ) : step === "live" ? (
          <>
            <DialogBody className="space-y-4 pt-2 text-center">
              <DialogHeader className="items-center p-0 text-center">
                <DialogTitle className="text-[22px] font-medium tracking-tight">{t.liveSite ? "Your site has it" : testing ? "Your link is ready" : "Your app is live"}</DialogTitle>
                <DialogDescription asChild>
                  <a href={result} target="_blank" rel="noreferrer" className="max-w-full truncate font-mono text-sm font-medium text-foreground underline-offset-4 hover:underline">{result.replace(/^https?:\/\//, "")}</a>
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap justify-center gap-2">
                <CopyLink url={result} />
                <Button asChild variant="outline"><a href={result} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open</a></Button>
                <Button variant="outline" aria-pressed={qr} onClick={() => setQr((v) => !v)}><QrCode className="size-3.5" /> QR code</Button>
              </div>
              {qr && <div className="flex justify-center"><Qr url={result} /></div>}
              {hosting && <div className="flex justify-center"><SecurityLine projectId={projectId} onSent={() => onOpenChange(false)} /></div>}
              {hosting && (
                <div className="space-y-2.5 rounded-lg border bg-surface p-3.5 text-left text-ui">
                  {testing ? (
                    <p className="text-muted-foreground">Look it over. When it's right, open Publish and choose <span className="text-foreground">Put it live</span>.</p>
                  ) : (
                    <>
                      <p className="text-muted-foreground">Keep building. Your changes stay private until you press <span className="text-foreground">Update</span>.</p>
                      {(host === "vercel" || host === "noveo") && (
                        <div className="flex items-center gap-3">
                          <span className="flex-1 text-muted-foreground">Want to try changes before everyone sees them?</span>
                          <Button size="sm" variant="outline" onClick={() => { setEnv("preview"); setUpdates(defaultUpdates("preview")); setSiteId(null); setName(host === "vercel" ? clean : envName(clean, "preview", t.nameMax)); setStep("address"); }}>Add a test link</Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </DialogBody>
            <DialogFooter className="flex-row justify-end">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <AgentHandoff
            handoff={{ kind, projectName, file: `${slug(projectName)}.zip`, site: wpSite, folders: kind === "wordpress" ? (pick.length ? pick : folders ?? []) : undefined }}
            ready={linuxReady}
            onBack={() => setStep("where")}
          />
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The recommended host first (Vercel, or the WordPress site), Noveo next, the other hosts, then downloads. */
function rank(id: ProviderId) {
  const t = targetOf(id);
  return id === "vercel" || id === "wp-live" ? 0 : t.own ? 1 : !t.host ? 3 : 2;
}

/** A download's title, by what's in it. */
const downloadTitle = (id: ProviderId) => (id === "wp-zip" ? "Download wp-content" : "Download the code");

/** A host to choose, as a radio card. */
function Choice({ on, onClick, provider, title, badge, good, line }: { on: boolean; onClick: () => void; provider: ProviderId; title: string; badge: string | null; good?: boolean; line: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", on ? "border-foreground/70 bg-accent/60" : "hover:bg-accent/40")}>
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-md", on ? "bg-foreground text-background" : "border bg-secondary")}><Logo provider={provider} className="size-3.5" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium">{title}{badge && <span className={cn("rounded-full px-1.5 text-2xs leading-4 font-medium", good ? "bg-ok/15 text-ok-text" : "bg-muted text-muted-foreground")}>{badge}</span>}</span>
        {line && <span className="block truncate text-xs text-muted-foreground">{line}</span>}
      </span>
      <span className={cn("size-4 shrink-0 rounded-full border-[1.5px]", on ? "border-[5px] border-foreground" : "border-muted-foreground/50")} />
    </button>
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

/** The run in four plain steps. */
function Steps({ phase, fraction, host, building }: { phase: string; fraction: number | null; host: string; building: boolean }) {
  const at = stepOf(phase);
  const rows = ["Checked it for problems", "Packed it up", building ? `${host} is building it` : `${host} is taking it`, "Making sure it opens"];
  return (
    <ol className="space-y-0.5 text-ui">
      {rows.map((label, i) => {
        const state = i < at ? "done" : i === at ? "now" : "next";
        return (
          <li key={label} className="space-y-1.5 py-1.5">
            <div className={cn("flex items-center gap-3", state === "next" && "text-muted-foreground")}>
              {state === "done" ? <Check className="size-4 text-ok" /> : state === "now" ? <Spinner className="size-4 text-agent" /> : <span className="size-4 rounded-full border-[1.5px] border-muted-foreground/40" />}
              <span className="flex-1">{label}</span>
              {state === "now" && i === 2 && building && <span className="text-xs text-muted-foreground">about a minute</span>}
            </div>
            {state === "now" && fraction !== null && (
              <div className="ml-7 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-agent transition-[width] duration-300" style={{ width: `${Math.max(4, Math.round(fraction * 100))}%` }} /></div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 1400); return () => clearTimeout(t); }, [done]);
  return (
    <Button onClick={() => void navigator.clipboard?.writeText(url).then(() => setDone(true))}>
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {done ? "Copied" : "Copy link"}
    </Button>
  );
}
