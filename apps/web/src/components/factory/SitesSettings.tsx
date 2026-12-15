// Project settings › Sites: everything about where a project is published, for any project in
// the list. The sites on the left (Add a site opens Publish); the chosen one's host, environment,
// address, domain, when it updates, its variables, building from GitHub, and its deploys with
// Roll back. Publishing needs the project open (its files are in that tab's Linux).
import { useEffect, useState } from "react";
import ExternalLink from "lucide-react/icons/external-link";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SecretInput } from "@/components/ui/secret-input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { canPromote, canRollback, publishSite, rollbackSite, targetOf } from "@/deploy";
import { OPEN_PUBLISH_EVENT } from "@/deploy/approvals";
import { canAddDomain } from "@/deploy/domains";
import type { DomainSetup } from "@/deploy/targets";
import { useDeployEnvNames } from "@/deploy/env";
import { ago } from "@/deploy/publishPlan";
import { ENV_LABEL, ENVS, liveOf, newerElsewhere, primaryOf, promoteSource, UPDATES_LABEL } from "@/deploy/sites";
import { siteRunOf, useDeployRun } from "@/deploy/state";
import { projectPrefs, siteVars, type CredentialProvider } from "@/deploy/store";
import { slug } from "@/deploy/source";
import type { DeployRecord, Site, SiteEnv, SiteUpdates } from "@/deploy/types";
import { useProjectSites } from "@/deploy/useSites";
import { cn } from "@/ui/utils";
import { useCredential } from "./deploy/Connect";
import { Logo } from "./deploy/Logo";
import { PutLiveDialog } from "./deploy/PutLiveDialog";

const UPDATES: SiteUpdates[] = ["click", "turn", "change"];

export function SitesSettings({ projectId, projectName, current }: { projectId: string; projectName: string; current: boolean }) {
  const { sites, primary } = useProjectSites(projectId);
  const [chosen, setChosen] = useState<string | null>(null);
  const site = sites?.find((s) => s.id === chosen) ?? (sites && primaryOf(sites, primary));
  const add = () => window.dispatchEvent(new CustomEvent(OPEN_PUBLISH_EVENT, { detail: { add: true } }));

  if (!sites) return <div className="h-40" />;
  return (
    <div className="space-y-5">
      <PageHeader title="Sites" description="Where this project is published. Each site has its own host, environment and variables." />
      {!sites.length ? (
        <div className="space-y-3 rounded-lg border px-4 py-5 text-center">
          <p className="text-ui">Not published yet.</p>
          <Button size="sm" onClick={add} disabled={!current}><Plus className="size-3.5" /> Add a site</Button>
          {!current && <p className="text-xs text-muted-foreground">Open the project to publish it.</p>}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-[12.5rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-0.5">
            {sites.map((s) => {
              const last = liveOf(s);
              return (
                <button key={s.id} type="button" onClick={() => setChosen(s.id)}
                  className={cn("flex flex-col gap-0.5 rounded-md px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50", s.id === site?.id ? "bg-accent" : "hover:bg-accent/50")}>
                  <span className="flex min-w-0 items-center gap-2">
                    {last ? <StatusDot tone={last.health && !last.health.ok ? "error" : "ok"} /> : <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />}
                    <span className="truncate font-mono text-xs font-medium">{s.name}</span>
                  </span>
                  <span className="truncate pl-3.5 text-2xs text-muted-foreground">{ENV_LABEL[s.env]} · {targetOf(s.provider).label}{s.id === primaryOf(sites, primary)?.id ? " · default" : ""}</span>
                </button>
              );
            })}
            <Button size="sm" variant="outline" className="mt-1.5" onClick={add} disabled={!current}><Plus className="size-3.5" /> Add a site</Button>
          </div>
          {site && <SiteDetail key={site.id} projectId={projectId} projectName={projectName} current={current} site={site} sites={sites} isPrimary={site.id === primaryOf(sites, primary)?.id} />}
        </div>
      )}
    </div>
  );
}

function Row({ label, children, top }: { label: string; children: React.ReactNode; top?: boolean }) {
  return (
    <div className={cn("grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 border-b py-2.5 text-ui", top ? "items-start" : "items-center")}>
      <span className={cn("text-muted-foreground", top && "pt-1.5")}>{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function SiteDetail({ projectId, projectName, current, site, sites, isPrimary }: { projectId: string; projectName: string; current: boolean; site: Site; sites: Site[]; isPrimary: boolean }) {
  const target = targetOf(site.provider);
  const patch = (fn: (s: Site) => Site) => void projectPrefs.patchSite(projectId, site.id, fn);
  const run = useDeployRun((s) => siteRunOf(s, projectId, site.id));
  const phase = useDeployRun((s) => s.phase);
  const error = useDeployRun((s) => (siteRunOf(s, projectId, site.id) === "error" ? s.error : null));
  const [name, setName] = useState(site.name);
  const [removing, setRemoving] = useState(false);
  const [putLive, setPutLive] = useState(false);
  const last = liveOf(site);
  // Promote only when another environment has a newer deploy than this one (as the card says).
  const from = site.env === "production" && canPromote(site.provider) && newerElsewhere(sites, site) ? promoteSource(sites, site) : null;
  const hosting = target.host && !target.liveSite;
  const commitName = () => { const n = slug(name || site.name, target.nameMax); setName(n); if (n !== site.name) patch((s) => ({ ...s, name: n })); };

  return (
    <div className="min-w-0">
      <Row label="Host">
        <div className="flex items-center gap-2">
          <Logo provider={site.provider} className="size-3.5" />
          <span>{target.label}</span>
          <AccountPicker site={site} onPick={(account) => patch((s) => ({ ...s, account }))} />
        </div>
      </Row>
      {hosting && (
        <Row label="Environment">
          <Segmented aria-label="Environment" size="sm" fill={false} value={site.env} onValueChange={(env: SiteEnv) => patch((s) => ({ ...s, env }))} options={ENVS.map((e) => ({ value: e, label: ENV_LABEL[e] }))} />
        </Row>
      )}
      {!target.liveSite && (
        <Row label="Address">
          <div className="flex h-8 items-center rounded-md border bg-background pr-2.5 focus-within:border-ring dark:bg-input/30">
            <Input aria-label="Name on the host" value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === "Enter" && commitName()} spellCheck={false}
              className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-xs shadow-none focus-visible:ring-0 dark:bg-transparent" />
            <span className="shrink-0 truncate font-mono text-2xs text-muted-foreground">{target.hostname(name, last, site.env).slice(name.length)}</span>
          </div>
        </Row>
      )}
      {hosting && <DomainRow projectId={projectId} site={site} />}
      {hosting && (
        <Row label="Updates" top>
          <div className="space-y-1">
            <Segmented aria-label="Updates" size="sm" fill={false} value={site.updates} onValueChange={(updates: SiteUpdates) => patch((s) => ({ ...s, updates }))} options={UPDATES.map((u) => ({ value: u, label: UPDATES_LABEL[u] }))} />
            <p className={cn("text-xs text-muted-foreground", site.env === "production" && site.updates !== "click" && "text-warn-text")}>
              {site.updates === "click" ? "Only when you publish." : site.updates === "turn" ? "When the agent finishes a turn with changes." : "A few seconds after each change."}
              {site.env === "production" && site.updates !== "click" ? " Visitors see each one." : ""}
            </p>
          </div>
        </Row>
      )}
      {hosting && (
        <Row label="Default">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox checked={isPrimary} onCheckedChange={(on) => void projectPrefs.patchSites(projectId, (list, p) => ({ sites: list, primary: on === true ? site.id : p.primary === site.id ? null : p.primary ?? null }))} />
            The Publish button updates this site
          </label>
        </Row>
      )}
      {hosting && <VariablesRow projectId={projectId} site={site} />}
      {hosting && site.provider === "vercel" && <GithubRow site={site} onChange={(github) => patch((s) => ({ ...s, github }))} />}
      <Row label="Versions" top>
        <History projectId={projectId} projectName={projectName} site={site} />
      </Row>

      {(run || error) && (
        <p className={cn("flex items-center gap-2 pt-3 text-xs", error ? "text-destructive" : "text-muted-foreground")}>
          {run === "running" && <Spinner className="size-3 text-agent" />}
          {run === "running" ? phase || "Publishing" : run === "queued" ? "Waiting for the deploy before it" : error?.message}
        </p>
      )}
      {from && putLive && <PutLiveDialog open onOpenChange={setPutLive} projectId={projectId} projectName={projectName} live={site} from={from} />}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-4">
        {removing ? (
          <>
            <span className="mr-auto text-xs text-muted-foreground">Remove it here? The site stays on {target.label}.</span>
            <Button size="sm" variant="ghost" onClick={() => setRemoving(false)}>Keep</Button>
            <Button size="sm" variant="destructive" onClick={() => void Promise.all([projectPrefs.patchSites(projectId, (list) => list.filter((s) => s.id !== site.id)), siteVars.set(projectId, site.id, {})])}>Remove</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" className="mr-auto text-destructive hover:text-destructive" onClick={() => setRemoving(true)}><Trash2 className="size-3.5" /> Remove site</Button>
            {last && <Button asChild size="sm" variant="ghost"><a href={last.url} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open</a></Button>}
            {from && <Button size="sm" variant="outline" disabled={run === "running"} onClick={() => setPutLive(true)}>Put the {ENV_LABEL[from.site.env].toLowerCase()} live</Button>}
            <Button size="sm" disabled={!current || run === "running" || run === "queued"} title={current ? undefined : "Open the project to publish it"}
              onClick={() => void publishSite(projectId, site.id, { projectName, allowDrops: error?.code === "drops" })}>
              {error?.code === "drops" ? "Delete the data and update" : site.env === "production" ? (last ? "Update live site" : "Put it online") : last ? "Update" : "Publish"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** The team or account the site deploys to, from the ones its host's sign-in can see. */
function AccountPicker({ site, onPick }: { site: Site; onPick: (a: Site["account"]) => void }) {
  const provider = (["vercel", "cloudflare", "railway"].includes(site.provider) ? site.provider : "vercel") as CredentialProvider;
  const cred = useCredential(provider);
  if (provider !== site.provider || !cred) return null;
  const own = "teamName" in cred ? cred.teamName : "accountName" in cred ? cred.accountName : "workspaceName" in cred ? cred.workspaceName : undefined;
  const choices = cred.choices ?? [];
  if (choices.length < 2) return <span className="truncate text-muted-foreground">· {site.account?.name ?? own ?? cred.user}</span>;
  const value = site.account?.id ?? "";
  return (
    <NativeSelect size="sm" aria-label="Team or account" value={value} wrapperClassName="ml-auto w-auto min-w-0" className="text-xs"
      onChange={(e) => { const c = choices.find((x) => (x.id ?? "") === e.target.value); onPick(c ? { id: c.id, name: c.name } : undefined); }}>
      {!site.account && <NativeSelectOption value="">{own ?? "The connected one"}</NativeSelectOption>}
      {choices.map((c) => <NativeSelectOption key={c.id ?? ""} value={c.id ?? ""}>{c.name}</NativeSelectOption>)}
    </NativeSelect>
  );
}

function DomainRow({ projectId, site }: { projectId: string; site: Site }) {
  const [draft, setDraft] = useState(site.domain ?? "");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<DomainSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!canAddDomain(site)) {
    return <Row label="Domain"><span className="text-xs text-muted-foreground">Add one in {targetOf(site.provider).label}'s dashboard.</span></Row>;
  }
  const go = async () => {
    setBusy(true); setError(null);
    try { setSetup(await (await import("@/deploy/domains")).addDomain(projectId, site, draft || site.domain || "")); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Row label="Domain" top>
      <div className="space-y-2">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <Input aria-label="Domain" placeholder="example.com" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} className="h-8 min-w-0 flex-1 font-mono text-xs" />
          <Button type="submit" size="sm" variant="outline" disabled={busy || !(draft || site.domain)}>{busy && <Spinner />}{site.domain && draft === site.domain ? "Check" : "Add"}</Button>
        </form>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {setup && (setup.ok ? <p className="text-xs text-ok-text">{draft} points here.</p> : (
          <div className="space-y-1.5 text-xs">
            <p className="text-muted-foreground">Set this at your domain's DNS, then check again:</p>
            {setup.records.map((r) => (
              <div key={`${r.type}${r.name}`} className="grid grid-cols-[3.5rem_4rem_minmax(0,1fr)] gap-2 rounded-md bg-muted px-2.5 py-1.5 font-mono text-2xs">
                <span>{r.type}</span><span>{r.name}</span><span className="truncate select-all">{r.value}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Row>
  );
}

/** The site's own variables, on top of what it gets from the project (shown by name only). */
function VariablesRow({ projectId, site }: { projectId: string; site: Site }) {
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [rev, setRev] = useState(0);
  useEffect(() => {
    let live = true;
    void siteVars.get(projectId, site.id).then((v) => live && setVars(v));
    return () => { live = false; };
  }, [projectId, site.id, rev]);
  const inherited = useDeployEnvNames(projectId, rev, site).filter((n) => !vars?.[n]);
  const save = async (next: Record<string, string>) => { await siteVars.set(projectId, site.id, next); setRev((n) => n + 1); };
  const ok = /^[A-Z][A-Z0-9_]{0,63}$/.test(name) && !!value;
  return (
    <Row label="Variables" top>
      <div className="space-y-2">
        {Object.keys(vars ?? {}).sort().map((k) => (
          <div key={k} className="flex h-7 items-center gap-2 text-xs">
            <span className="font-mono">{k}</span>
            <span className="flex-1 font-mono text-muted-foreground/60">••••••</span>
            <Button size="icon-xs" variant="ghost" className="text-muted-foreground" aria-label={`Remove ${k}`} onClick={() => { const n = { ...vars }; delete n[k]; void save(n); }}><Trash2 className="size-3.5" /></Button>
          </div>
        ))}
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) { void save({ ...vars, [name]: value }); setName(""); setValue(""); } }}>
          <Input aria-label="Variable name" placeholder="NAME" value={name} onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))} className="h-8 w-36 font-mono text-xs" />
          <SecretInput aria-label="Variable value" noun="value" placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} className="h-8 min-w-0 flex-1" />
          <Button type="submit" size="sm" variant="outline" disabled={!ok}>Add</Button>
        </form>
        {inherited.length > 0 && <p className="text-xs text-muted-foreground">Also gets {inherited.join(", ")} from the project.</p>}
        <p className="text-xs text-muted-foreground">They stay in this browser and go only to this site's host.</p>
      </div>
    </Row>
  );
}

/** Build from GitHub (Vercel): publishing commits to a branch and Vercel builds that commit. */
function GithubRow({ site, onChange }: { site: Site; onChange: (g: Site["github"]) => void }) {
  const [repo, setRepo] = useState(site.github ? `${site.github.owner}/${site.github.name}` : "");
  const [branch, setBranch] = useState(site.github?.branch ?? `noveo-${site.env}`);
  const parsed = /^([\w.-]+)\/([\w.-]+)$/.exec(repo.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, ""));
  const on = !!site.github;
  return (
    <Row label="GitHub" top>
      {on ? (
        <div className="flex items-center gap-2 text-xs">
          <span className="min-w-0 flex-1 truncate font-mono">{site.github!.owner}/{site.github!.name} · {site.github!.branch}</span>
          <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => onChange(undefined)}>Stop</Button>
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (parsed && branch.trim()) onChange({ owner: parsed[1]!, name: parsed[2]!, branch: branch.trim() }); }}>
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Repository" placeholder="owner/repo" value={repo} onChange={(e) => setRepo(e.target.value)} spellCheck={false} className="h-8 min-w-0 flex-1 font-mono text-xs" />
            <Input aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} spellCheck={false} className="h-8 w-36 font-mono text-xs" />
            <Button type="submit" size="sm" variant="outline" disabled={!parsed || !branch.trim()}>Build from it</Button>
          </div>
          <p className="text-xs text-muted-foreground">Each publish is a commit on that branch, and Vercel builds it. Needs Vercel's GitHub app on the repository.</p>
        </form>
      )}
    </Row>
  );
}

function History({ projectId, projectName, site }: { projectId: string; projectName: string; site: Site }) {
  if (!site.history.length) return <span className="text-xs text-muted-foreground">None yet.</span>;
  return (
    <div className="space-y-0.5">
      {site.history.map((r: DeployRecord, i) => (
        <div key={`${r.at}${i}`} className="flex h-7 items-center gap-2 text-xs">
          {i === 0 ? <StatusDot tone={r.health && !r.health.ok ? "error" : "ok"} /> : <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/30" />}
          <span className="min-w-0 flex-1 truncate">
            {new Date(r.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            <span className="text-muted-foreground">{r.via === "promote" ? " · promoted" : r.via === "rollback" ? " · rolled back" : ""}{r.health && !r.health.ok ? ` · answered ${r.health.status ?? "nothing"}` : ""}{i === 0 ? ` · ${ago(r.at)}` : ""}</span>
          </span>
          {i === 0 ? <span className="text-ok-text">Live</span> : canRollback(site.provider, r) ? (
            <Button size="xs" variant="ghost" onClick={() => void rollbackSite(projectId, site.id, r, { projectName })}>Go back to this</Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Overview's Sites row: each live site's link and environment. */
export function SitesOverview({ projectId }: { projectId: string }) {
  const { sites } = useProjectSites(projectId);
  const live = (sites ?? []).filter((s) => liveOf(s));
  if (!sites) return <>Loading…</>;
  if (!live.length) return <>Not published</>;
  return (
    <span className="flex flex-col gap-1">
      {live.map((s) => {
        const url = liveOf(s)!.url;
        return (
          <span key={s.id} className="flex min-w-0 items-center gap-1.5">
            <a href={url} target="_blank" rel="noopener" className="inline-flex min-w-0 items-center gap-1 truncate underline underline-offset-2">
              <span className="truncate">{url.replace(/^https:\/\//, "")}</span><ExternalLink className="size-3 shrink-0" />
            </a>
            <span className="shrink-0 text-xs text-muted-foreground">{ENV_LABEL[s.env]}</span>
          </span>
        );
      })}
    </span>
  );
}
