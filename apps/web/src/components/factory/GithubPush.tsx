// "Save to GitHub": the push dialog as steps (connect GitHub, pick or make a repository, save, done),
// with one picture across the top that follows along (githubScene.ts). Words a visitor knows:
// "save" and "repository", never "push", "owner/name" or "branch" unless they open More options.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ExternalLink, Lock, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { TextLink } from "@/components/ui/text-link";
import { BehindError, createRepo, getLink, getRepo, listRepos, parseRepo, pushFiles, setLink, type Link, type Repo } from "@/github";
import { installationSettingsUrl } from "@/githubApp";
import { filesToPush, slug } from "@/importDir";
import { getState, useFactory } from "@/ui/factory";
import { dialogOpen, notifyAfter } from "@/ui/notify";
import { openSource } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { Stepper, type Step } from "./Stepper";
import { Avatar, GithubAccount, GithubMark, useGithub } from "./GithubAccount";
import { GithubPicture } from "./GithubPicture";

type Target = { owner: string; name: string; fullName: string; private?: boolean } | { fresh: true };

export function PushWizard({ setWorking }: { setWorking: (b: boolean) => void }) {
  const gh = useGithub();
  const who = gh === undefined ? undefined : gh?.account ?? null;
  const app = gh?.mode?.kind === "app" ? gh.mode : null;
  const connected = !!who && !(app && !app.installationId);
  const projectId = useFactory((s) => s.projectId);
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const title = project?.name ?? "This project";

  const [at, setAt] = useState(0);
  const [link, setLinkState] = useState<Link | null | undefined>(undefined);
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [target, setTarget] = useState<Target | null>(null);
  const [name, setName] = useState(() => slug(project?.name ?? "app"));
  const [priv, setPriv] = useState(true);
  const [more, setMore] = useState(false);
  const [branch, setBranch] = useState("");
  const [message, setMessage] = useState("Update from Noveo");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [behind, setBehind] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // Connected already (or just now): straight on to the repository.
  const [moved, setMoved] = useState(false);
  if (connected && at === 0 && !moved) { setMoved(true); setAt(1); }

  // A project that came from GitHub, or was saved there before, goes back to the same place.
  useEffect(() => {
    if (!projectId) return;
    void getLink(projectId).then((l) => {
      setLinkState(l ?? null);
      if (l) { setTarget({ owner: l.owner, name: l.name, fullName: `${l.owner}/${l.name}` }); setBranch(l.branch); }
    });
  }, [projectId]);

  // The repositories Noveo can see; Refresh after making or sharing one on GitHub.
  const [loads, setLoads] = useState(0);
  const load = () => { setRepos(null); setListError(null); setLoads((n) => n + 1); };
  useEffect(() => {
    if (!connected) return;
    let live = true;
    listRepos().then((r) => { if (live) setRepos(r); }, (e) => { if (live) setListError((e as Error).message); });
    return () => { live = false; };
  }, [connected, loads]);

  const pasted = parseRepo(q);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (repos ?? []).filter((r) => !t || r.fullName.toLowerCase().includes(t)).slice(0, 100);
  }, [repos, q]);

  const fresh = !!target && "fresh" in target;
  const picked = target && !("fresh" in target) ? target : null;
  const where = fresh ? `${who?.login ?? "you"}/${name.trim()}` : picked?.fullName ?? "";
  const sameAsLink = !!link && !!picked && link.owner === picked.owner && link.name === picked.name;

  async function save(anyway = false) {
    if (!who || !projectId || !target) return;
    setBusy(true); setWorking(true); setError(null); setBehind(false);
    const log = (l: string) => setStatus(l);
    try {
      let repo: Repo;
      if ("fresh" in target) {
        log("Making the repository…");
        repo = await createRepo(name.trim(), priv, `${title}, made with Noveo`);
      } else repo = await getRepo(target.owner, target.name);
      const b = branch.trim() || repo.defaultBranch;
      log("Gathering the project's files…");
      const files = await filesToPush();
      const base = link && link.owner === repo.owner && link.name === repo.name && link.branch === b ? link.sha : undefined;
      const push = pushFiles({ owner: repo.owner, name: repo.name, branch: b, files, message: message.trim() || "Update from Noveo", base, anyway, log });
      const r = await notifyAfter(
        push.catch((e) => { throw e instanceof BehindError ? Object.assign(e, { quiet: true }) : e; }),
        { title: "Saved to GitHub", body: repo.fullName, tag: "github", action: { url: `https://github.com/${repo.owner}/${repo.name}/tree/${encodeURIComponent(b)}` }, watching: dialogOpen },
        (e) => (e as { quiet?: boolean }).quiet
          ? { title: "Not saved yet", body: "The repository changed on GitHub: see the dialog.", tag: "github", whenVisible: "skip", watching: () => true }
          : { title: "Couldn't save to GitHub", body: (e instanceof Error ? e.message : String(e)).split("\n").pop(), tag: "github", watching: dialogOpen },
      );
      await setLink(projectId, { owner: repo.owner, name: repo.name, branch: b, sha: r.sha });
      setLinkState({ owner: repo.owner, name: repo.name, branch: b, sha: r.sha });
      setDone(r.url);
      setAt(3);
    } catch (e) {
      if (e instanceof BehindError) setBehind(true);
      else setError((e as Error).message);
    } finally {
      setBusy(false); setWorking(false); setStatus("");
    }
  }

  const steps: Step[] = [
    {
      id: "connect",
      title: "Connect GitHub",
      label: "GitHub",
      content: (
        <div className="space-y-3">
          <p className="text-ui leading-relaxed text-muted-foreground">
            {app && !app.installationId
              ? "One more thing on GitHub: choose which repositories Noveo may save to. You can change this later."
              : "Noveo saves your project to your GitHub account, straight from this tab. Your sign-in stays in this browser."}
          </p>
          <GithubAccount compact />
        </div>
      ),
      action: { label: <>Next <ArrowRight className="size-3.5" /></>, disabled: !connected, onClick: () => setAt(1) },
    },
    {
      id: "repo",
      title: link ? "Where should it go?" : "Pick a repository",
      label: "Repository",
      content: (
        <div className="space-y-3">
          <p className="text-ui leading-relaxed text-muted-foreground">
            {link ? <>This project is already saved in <span className="font-medium text-foreground">{link.owner}/{link.name}</span>. Keep it there, or pick another.</> : "A repository is a folder for your project on GitHub. Make a new one, or use one you have."}
          </p>
          <button
            type="button"
            onClick={() => setTarget({ fresh: true })}
            className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-accent/60", fresh && "border-ring bg-accent/60")}
          >
            <span className="grid size-7 place-items-center rounded-md bg-muted"><Plus className="size-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-ui font-medium">Make a new one</span>
              <span className="block truncate text-xs text-muted-foreground">{app ? "You make it on GitHub, then share it with Noveo" : `In your account, @${who?.login ?? ""}`}</span>
            </span>
          </button>
          {fresh && (app ? (
            <ol className="space-y-2 rounded-lg border bg-surface/40 px-3 py-2.5 text-ui text-muted-foreground">
              <li className="flex gap-2.5"><Num n={1} /> <span><TextLink href="https://github.com/new" target="_blank" rel="noopener">Make the repository on GitHub</TextLink>.</span></li>
              <li className="flex gap-2.5"><Num n={2} /> <span>{app.installationId ? <TextLink href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener">Let Noveo use it</TextLink> : "Let Noveo use it"}.</span></li>
              <li className="flex gap-2.5"><Num n={3} /> <span>Come back and pick it below.</span></li>
            </ol>
          ) : (
            <div className="space-y-2 rounded-lg border bg-surface/40 px-3 py-2.5">
              <Field>
                <FieldLabel htmlFor="gh-name">Name</FieldLabel>
                <div className="flex items-center gap-2">
                  {who && <Avatar account={who} className="size-5" />}
                  <Input id="gh-name" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} className="h-8 flex-1 text-ui" />
                </div>
              </Field>
              <label className="flex items-center gap-2 text-ui">
                <Checkbox checked={priv} onCheckedChange={(v) => setPriv(v === true)} /> Only you can see it
              </label>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your repositories" spellCheck={false} className="h-8 flex-1 text-ui" />
            <Button variant="ghost" size="icon" className="size-8" aria-label="Refresh" onClick={load}><RefreshCw className="size-3.5" /></Button>
          </div>
          <div className="h-44 overflow-y-auto rounded-md border p-1">
            {!repos && !listError && <p className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-muted-foreground"><Spinner className="size-3" /> Loading your repositories…</p>}
            {listError && <p className="px-2 py-1.5 text-xs text-destructive">{listError}</p>}
            {repos && !shown.length && (
              pasted ? (
                <Row label={`${pasted.owner}/${pasted.name}`} on={picked?.fullName === `${pasted.owner}/${pasted.name}`} onClick={() => setTarget({ ...pasted, fullName: `${pasted.owner}/${pasted.name}` })} />
              ) : (
                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                  {repos.length ? "Nothing matches." : app ? "Noveo can't see any repositories yet." : "You have no repositories yet."}
                  {app?.installationId && <> <TextLink href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener">Choose some</TextLink></>}
                </p>
              )
            )}
            {shown.map((r) => <Row key={r.fullName} label={r.fullName} priv={r.private} hint={r.description} on={picked?.fullName === r.fullName} onClick={() => setTarget(r)} />)}
          </div>
        </div>
      ),
      action: { label: <>Next <ArrowRight className="size-3.5" /></>, disabled: !target || (fresh && (!!app || !name.trim())), onClick: () => setAt(2) },
    },
    {
      id: "save",
      title: "Save to GitHub",
      label: "Save",
      noBack: busy,
      content: (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-ui">
            <span className="min-w-0 truncate font-medium">{title}</span>
            <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
            <GithubMark className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{where}</span>
            {fresh && <span className="ml-auto shrink-0 text-xs text-muted-foreground">new{priv ? ", private" : ""}</span>}
          </div>
          <p className="text-ui leading-relaxed text-muted-foreground">
            {fresh ? "Noveo makes the repository and saves every file in it."
              : sameAsLink ? "Your latest changes are saved on top of what's there."
              : "This project's files replace the ones in it. Earlier versions stay in its history on GitHub."}
          </p>
          {!more ? (
            <Button size="inline" variant="link" className="text-xs text-muted-foreground" onClick={() => setMore(true)}>More options</Button>
          ) : (
            <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
              <Field>
                <FieldLabel htmlFor="gh-branch">Branch</FieldLabel>
                <Input id="gh-branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" disabled={busy} spellCheck={false} className="h-8 font-mono text-xs" />
              </Field>
              <Field>
                <FieldLabel htmlFor="gh-msg">What changed</FieldLabel>
                <Input id="gh-msg" value={message} onChange={(e) => setMessage(e.target.value)} disabled={busy} className="h-8 text-ui" />
              </Field>
            </div>
          )}
          {busy && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="size-3" /> {status || "Saving…"}</p>}
          {error && <p className="text-xs text-destructive">{error}</p>}
          {behind && (
            <div className="space-y-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2.5 text-ui">
              <p>Someone changed {where} on GitHub since this project last saved there. Replace their files with yours? Their changes stay in the history.</p>
              <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void save(true)}>Replace anyway</Button>
            </div>
          )}
        </div>
      ),
      action: { label: <>{busy ? <Spinner /> : <GithubMark className="size-3.5" />} Save to GitHub</>, disabled: busy || !who || getState().busy || link === undefined, onClick: () => void save() },
    },
    {
      id: "done",
      title: "Saved",
      label: "Done",
      noBack: true,
      content: (
        <div className="space-y-3">
          <p className="text-ui leading-relaxed text-muted-foreground">{title} is on GitHub in <span className="font-medium text-foreground">{where}</span>. Next time, it saves to the same place.</p>
          {done && (
            <Button variant="outline" size="sm" className="h-8 gap-1.5" asChild>
              <a href={done} target="_blank" rel="noopener">Open on GitHub <ExternalLink className="size-3.5" /></a>
            </Button>
          )}
        </div>
      ),
      action: { label: "Done", onClick: () => openSource(null) },
    },
  ];

  const stage = { link: connected ? 1 : 0, repo: at >= 1 && target ? 1 : 0, flow: busy ? 1 : 0, done: at === 3 ? 1 : 0 };
  return (
    <>
      <DialogTitle className="sr-only">Save to GitHub</DialogTitle>
      <DialogDescription className="sr-only">Save this project to a GitHub repository in a few steps.</DialogDescription>
      <Stepper
        layout="rail" steps={steps} at={at} onAt={setAt} onCancel={busy ? undefined : () => openSource(null)}
        picture={<GithubPicture stage={stage} className="absolute inset-0" />}
        heading={<div className="space-y-1"><p className="text-title font-medium tracking-tight">Save to GitHub</p><p className="text-xs leading-relaxed text-muted-foreground">Keep a copy of {title} on GitHub, and save to it again any time.</p></div>}
      />
    </>
  );
}

function Num({ n }: { n: number }) {
  return <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-2xs font-medium text-foreground tabular-nums">{n}</span>;
}

function Row({ label, priv, hint, on, onClick }: { label: string; priv?: boolean; hint?: string | null; on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent", on && "bg-accent")}>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate text-ui">{label}{priv && <Lock className="size-3 shrink-0 text-muted-foreground" />}</span>
        {hint && <span className="block truncate text-2xs text-muted-foreground">{hint}</span>}
      </span>
    </button>
  );
}
