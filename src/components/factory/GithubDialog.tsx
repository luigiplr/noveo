import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BehindError, createRepo, getLink, getRepo, listRepos, parseRepo, pushFiles, setLink, statusOf, type Link, type Repo } from "@/github";
import { filesToPush, importRepo, slug } from "@/importDir";
import { getState, useFactory } from "@/ui/factory";
import { dialogOpen, notifyAfter } from "@/ui/notify";
import { openSource, useSourceDialog } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { Avatar, GithubAccount, useGithub } from "./GithubAccount";
import { installationSettingsUrl } from "@/githubApp";

/** Lines of a running import or push. */
export function useLog() {
  const [lines, setLines] = useState<string[]>([]);
  return { lines, log: (l: string) => setLines((x) => [...x, l]), clear: () => setLines([]) };
}

export function LogView({ lines, error }: { lines: string[]; error?: string | null }) {
  if (!lines.length && !error) return null;
  return (
    <div className="max-h-40 overflow-y-auto rounded-md border bg-term px-3 py-2 font-mono text-[11.5px] leading-relaxed text-muted-foreground">
      {lines.map((l, i) => <div key={i} className="break-words whitespace-pre-wrap">{l}</div>)}
      {error && <div className="break-words whitespace-pre-wrap text-destructive">{error}</div>}
    </div>
  );
}

/** GitHub: the account, "New from GitHub repo" and "Push to GitHub". */
export function GithubDialog() {
  const d = useSourceDialog();
  const kind = d?.kind === "github" || d?.kind === "import-github" || d?.kind === "push" ? d.kind : null;
  const [working, setWorking] = useState(false);
  return (
    <Dialog open={!!kind} onOpenChange={(o) => { if (!o && !working) openSource(null); }}>
      <DialogContent size="lg">
        {kind === "github" && <AccountPane />}
        {kind === "import-github" && <ImportPane setWorking={setWorking} />}
        {kind === "push" && <PushPane setWorking={setWorking} />}
      </DialogContent>
    </Dialog>
  );
}

function AccountPane() {
  return (
    <>
      <DialogHeader>
        <DialogTitle>GitHub</DialogTitle>
        <DialogDescription>Import your repositories and push projects to them. Everything goes from this tab to GitHub's API.</DialogDescription>
      </DialogHeader>
      <DialogBody><GithubAccount /></DialogBody>
    </>
  );
}

function ago(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 60) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

function ImportPane({ setWorking }: { setWorking: (b: boolean) => void }) {
  const gh = useGithub();
  const who = gh === undefined ? undefined : gh?.account ?? null;
  const app = gh?.mode?.kind === "app" ? gh.mode : null;
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<{ owner: string; name: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { lines, log } = useLog();

  useEffect(() => {
    if (!who) return;
    listRepos().then(setRepos, (e) => setError((e as Error).message));
  }, [who]);

  const pasted = parseRepo(q);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (repos ?? []).filter((r) => !t || r.fullName.toLowerCase().includes(t)).slice(0, 100);
  }, [repos, q]);

  async function go() {
    let target = picked;
    if (!target && pasted) target = { owner: pasted.owner, name: pasted.name, label: `${pasted.owner}/${pasted.name}` };
    if (!target) return;
    setBusy(true); setWorking(true); setError(null);
    try {
      // A public repository imports without an account; check it exists first for a clear message.
      if (!who) await getRepo(target.owner, target.name).catch((e) => { throw statusOf(e) === 404 ? new Error("No such public repository (connect GitHub for private ones).") : statusOf(e) === 403 ? new Error("GitHub's limit for requests without a token is used up: connect GitHub.") : e; });
      await importRepo({ owner: target.owner, name: target.name }, { name: target.name, log });
      openSource(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false); setWorking(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New from GitHub repo</DialogTitle>
        <DialogDescription>Its files at the default branch, copied into a new project in this tab's Linux. Push sends changes back as a commit.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        {(who === null || (app && !app.installationId)) && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Connect GitHub to pick from your repositories, or paste a public one's URL.</p>
            <GithubAccount compact />
          </div>
        )}
        <Input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setPicked(null); }}
          placeholder={who ? "Search your repositories, or paste a URL" : "https://github.com/owner/repo"}
          spellCheck={false}
          className="h-8 text-[13px]"
          disabled={busy}
        />
        {who && (
          <div className="h-56 overflow-y-auto rounded-md border p-1">
            {!repos && !error && <p className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Loading repositories…</p>}
            {repos && !filtered.length && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                {pasted ? `Import ${pasted.owner}/${pasted.name} from the URL.` : app && !repos.length ? "Your Noveo app has no repositories yet." : "No repository matches."}
                {app?.installationId && !pasted && (
                  <> <a href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener" className="text-foreground underline underline-offset-2">Add repositories</a></>
                )}
              </p>
            )}
            {filtered.map((r) => (
              <button
                key={r.fullName}
                disabled={busy}
                onClick={() => setPicked({ owner: r.owner, name: r.name, label: r.fullName })}
                className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent", picked?.label === r.fullName && "bg-accent")}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-[13px]">{r.fullName}{r.private && <Lock className="size-3 shrink-0 text-muted-foreground" />}</div>
                  {r.description && <div className="truncate text-[11px] text-muted-foreground">{r.description}</div>}
                </div>
                <span className="shrink-0 text-[11px] text-muted-foreground">{ago(r.updatedAt)}</span>
              </button>
            ))}
          </div>
        )}
        <LogView lines={lines} error={error} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={() => openSource(null)}>Cancel</Button>
        <Button disabled={busy || (!picked && !pasted)} onClick={() => void go()}>
          {busy && <Loader2 className="size-3.5 animate-spin" />} {picked ? `Import ${picked.label}` : pasted ? `Import ${pasted.owner}/${pasted.name}` : "Import"}
        </Button>
      </DialogFooter>
    </>
  );
}

function PushPane({ setWorking }: { setWorking: (b: boolean) => void }) {
  const gh = useGithub();
  const who = gh === undefined ? undefined : gh?.account ?? null;
  const app = gh?.mode?.kind === "app" ? gh.mode : null;
  const projectId = useFactory((s) => s.projectId);
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const [link, setLinkState] = useState<Link | null | undefined>(undefined);
  const [mode, setMode] = useState<"new" | "existing">("new");
  // The app can't create repositories in a personal account: it pushes to one made on GitHub.
  const viaApp = !!app;
  useEffect(() => { if (viaApp) setMode("existing"); }, [viaApp]);
  const [name, setName] = useState(() => slug(project?.name ?? "app"));
  const [existing, setExisting] = useState("");
  const [priv, setPriv] = useState(true);
  const [branch, setBranch] = useState("main");
  const [message, setMessage] = useState("Built with Noveo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [behind, setBehind] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { lines, log } = useLog();

  // A project imported from GitHub (or pushed before) goes back to that repository and branch.
  useEffect(() => {
    if (!projectId) return;
    void getLink(projectId).then((l) => {
      setLinkState(l ?? null);
      if (l) { setMode("existing"); setExisting(`${l.owner}/${l.name}`); setBranch(l.branch); }
    });
  }, [projectId]);

  async function go(anyway = false) {
    if (!who || !projectId) return;
    setBusy(true); setWorking(true); setError(null); setBehind(false);
    try {
      let repo: Repo;
      if (mode === "new") {
        log(`Creating ${who.login}/${name} (${priv ? "private" : "public"})…`);
        repo = await createRepo(name, priv, `${project?.name ?? "An app"}, made with Noveo`);
      } else {
        const p = parseRepo(existing);
        if (!p) throw new Error("Enter owner/name or the repository's URL.");
        repo = await getRepo(p.owner, p.name);
      }
      const b = branch.trim() || repo.defaultBranch;
      const files = await filesToPush();
      const same = link && link.owner === repo.owner && link.name === repo.name && link.branch === b;
      const push = pushFiles({ owner: repo.owner, name: repo.name, branch: b, files, message: message.trim() || "Update", base: same ? link.sha : undefined, anyway, log });
      // A branch that moved on is the dialog's to explain (Push anyway), not a notification's.
      const r = await notifyAfter(
        push.catch((e) => { throw e instanceof BehindError ? Object.assign(e, { quiet: true }) : e; }),
        { title: "Pushed to GitHub", body: `${repo.fullName} · ${b}`, tag: "github", action: { url: `https://github.com/${repo.owner}/${repo.name}/tree/${encodeURIComponent(b)}` }, watching: dialogOpen },
        (e) => (e as { quiet?: boolean }).quiet
          ? { title: "Push waiting", body: "The branch has newer commits: see the push dialog.", tag: "github", whenVisible: "skip", watching: () => true }
          : { title: "Push failed", body: (e instanceof Error ? e.message : String(e)).split("\n").pop(), tag: "github", watching: dialogOpen },
      );
      await setLink(projectId, { owner: repo.owner, name: repo.name, branch: b, sha: r.sha });
      setDone(r.url);
    } catch (e) {
      if (e instanceof BehindError) setBehind(true);
      setError(e instanceof BehindError ? `${e.message} Someone pushed to it since you imported. Import it again to get their changes, or push anyway (their files are replaced by yours; their commits stay in the history).` : (e as Error).message);
    } finally {
      setBusy(false); setWorking(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Push to GitHub</DialogTitle>
        <DialogDescription>One commit with “{project?.name ?? "this project"}”'s files (less .gitignore's, node_modules and .next), through GitHub's API.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {who === null || (app && !app.installationId) ? (
          <GithubAccount compact />
        ) : who ? (
          <>
            {!app && <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {([["new", "New repository"], ["existing", "Existing repository"]] as const).map(([v, label]) => (
                <button key={v} disabled={busy} onClick={() => setMode(v)} className={cn("rounded-md px-2.5 py-1.5 text-[12.5px] font-medium transition-colors", mode === v ? "bg-background shadow-xs" : "text-muted-foreground hover:text-foreground")}>
                  {label}
                </button>
              ))}
            </div>}
            {mode === "new" ? (
              <div className="space-y-1.5">
                <Label htmlFor="gh-name" className="text-[13px]">Repository</Label>
                <div className="flex items-center gap-2">
                  <span className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground"><Avatar account={who} className="size-5" />{who.login} /</span>
                  <Input id="gh-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} spellCheck={false} className="h-8 flex-1 font-mono text-[12.5px]" />
                </div>
                <label className="flex items-center gap-2 pt-1 text-[13px]">
                  <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} disabled={busy} className="accent-foreground" /> Private
                </label>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="gh-existing" className="text-[13px]">Repository</Label>
                <Input id="gh-existing" value={existing} onChange={(e) => setExisting(e.target.value)} disabled={busy} placeholder="owner/name or https://github.com/owner/name" spellCheck={false} className="h-8 font-mono text-[12.5px]" />
                <p className="text-[11px] text-muted-foreground">{link ? `Imported from ${link.owner}/${link.name} at ${link.sha.slice(0, 7)}.` : "The branch's files become this project's; its history stays."}</p>
                {app?.installationId && !link && (
                  <p className="text-[11px] text-muted-foreground">
                    For a new one, <a href="https://github.com/new" target="_blank" rel="noopener" className="text-foreground underline underline-offset-2">make it on GitHub</a>, then{" "}
                    <a href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener" className="text-foreground underline underline-offset-2">add it to your Noveo app</a>.
                  </p>
                )}
              </div>
            )}
            <div className="grid grid-cols-[1fr_2fr] gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="gh-branch" className="text-[13px]">Branch</Label>
                <Input id="gh-branch" value={branch} onChange={(e) => setBranch(e.target.value)} disabled={busy} spellCheck={false} className="h-8 font-mono text-[12.5px]" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gh-msg" className="text-[13px]">Commit message</Label>
                <Input id="gh-msg" value={message} onChange={(e) => setMessage(e.target.value)} disabled={busy} className="h-8 text-[13px]" />
              </div>
            </div>
          </>
        ) : null}
        <LogView lines={lines} error={error} />
        {done && (
          <a href={done} target="_blank" rel="noopener" className="flex items-center gap-1.5 text-[13px] text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground">
            Pushed: open it on GitHub <ExternalLink className="size-3" />
          </a>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={() => openSource(null)}>{done ? "Close" : "Cancel"}</Button>
        {!done && (
          <>
            {behind && <Button variant="outline" disabled={busy} onClick={() => void go(true)}>Push anyway</Button>}
            <Button disabled={busy || !who || getState().busy || link === undefined || (mode === "new" ? !name.trim() : !existing.trim())} onClick={() => void go()}>
              {busy && <Loader2 className="size-3.5 animate-spin" />} {mode === "new" ? "Create and push" : "Push"}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
