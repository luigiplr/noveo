import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Lock from "lucide-react/icons/lock";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { getRepo, listRepos, parseRepo, statusOf, type Repo } from "@/github";
import { importRepo, type ImportedRepo } from "@/importDir";
import { openSource, useSourceDialog } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { GithubAccount, useGithub } from "./GithubAccount";
import { PushWizard } from "./GithubPush";
import { installationSettingsUrl } from "@/githubApp";
import { Spinner } from "@/components/ui/spinner";
import type { RepoPath } from "@/githubRepo";
import { GithubImportSuccess } from "./GithubImportSuccess";

/** Lines of a running import or push. */
export function useLog() {
  const [lines, setLines] = useState<string[]>([]);
  const log = useCallback((l: string) => setLines((x) => [...x, l]), []);
  const clear = useCallback(() => setLines([]), []);
  return { lines, log, clear };
}

export function LogView({ lines, error }: { lines: string[]; error?: string | null }) {
  if (!lines.length && !error) return null;
  return (
    <div className="max-h-40 overflow-y-auto rounded-md border bg-term px-3 py-2 font-mono text-2xs leading-relaxed text-muted-foreground">
      {lines.map((l, i) => <div key={i} className="break-words whitespace-pre-wrap">{l}</div>)}
      {error && <div className="break-words whitespace-pre-wrap text-destructive">{error}</div>}
    </div>
  );
}

/** GitHub: the account, "New from GitHub repo" and "Save to GitHub" (GithubPush.tsx). */
export function GithubDialog() {
  const d = useSourceDialog();
  const kind = d?.kind === "github" || d?.kind === "import-github" || d?.kind === "push" ? d.kind : null;
  const [working, setWorking] = useState(false);
  return (
    <Dialog open={!!kind} onOpenChange={(o) => { if (!o && !working) openSource(null); }}>
      {kind === "push" ? (
        <DialogContent data-ph-mask className="sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
          <PushWizard setWorking={setWorking} />
        </DialogContent>
      ) : (
        <DialogContent data-ph-mask size="lg">
          {kind === "github" && <AccountPane />}
          {kind === "import-github" && <ImportPane setWorking={setWorking} repo={d?.kind === "import-github" ? d.repo : undefined} result={d?.kind === "import-github" ? d.result : undefined} />}
        </DialogContent>
      )}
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

// The Dialog switches Radix for a phone sheet at 640 px, remounting this pane. A linked import
// must not start again (or lose its confirmation) when that happens.
let autoImportKey = "";

function ImportPane({ setWorking, repo, result }: { setWorking: (b: boolean) => void; repo?: RepoPath; result?: ImportedRepo }) {
  const gh = useGithub();
  const who = gh === undefined ? undefined : gh?.account ?? null;
  const app = gh?.mode?.kind === "app" ? gh.mode : null;
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [q, setQ] = useState(repo ? `${repo.owner}/${repo.name}` : "");
  const [picked, setPicked] = useState<(RepoPath & { label: string }) | null>(repo ? { ...repo, label: `${repo.owner}/${repo.name}` } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authNeeded, setAuthNeeded] = useState(false);
  const [done, setDone] = useState<ImportedRepo | null>(result ?? null);
  const retryOnConnect = useRef(false);
  const { lines, log } = useLog();

  useEffect(() => {
    if (!who) return;
    listRepos().then(setRepos, (e) => setError((e as Error).message));
  }, [who]);

  const pasted = useMemo(() => parseRepo(q), [q]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (repos ?? []).filter((r) => !t || r.fullName.toLowerCase().includes(t)).slice(0, 100);
  }, [repos, q]);

  const go = useCallback(async () => {
    let target = picked;
    if (!target && pasted) target = { owner: pasted.owner, name: pasted.name, label: `${pasted.owner}/${pasted.name}` };
    if (!target) return;
    setBusy(true); setWorking(true); setError(null); setAuthNeeded(false);
    try {
      // A public repository imports without an account. GitHub answers 404 for a private one too.
      if (!who) await getRepo(target.owner, target.name).catch((e) => {
        const status = statusOf(e);
        if (status === 404) {
          retryOnConnect.current = true;
          setAuthNeeded(true);
          throw new Error("This repository is private, or it doesn't exist. Connect GitHub to continue.");
        }
        if (status === 403) throw new Error("GitHub's limit for requests without a token is used up: connect GitHub.");
        throw e;
      });
      const result = await importRepo({ owner: target.owner, name: target.name, ...(target.branch ? { branch: target.branch } : {}) }, { name: target.name, log });
      setDone(result);
      openSource({ kind: "import-github", result });
    } catch (e) {
      const status = statusOf(e);
      if (status === 401 || status === 404) setAuthNeeded(true);
      setError(status === 404 && who ? "GitHub can't access this repository. Check its connection and repository access." : (e as Error).message);
    } finally {
      setBusy(false); setWorking(false);
    }
  }, [picked, pasted, who, log, setWorking]);

  useEffect(() => {
    // The saved account decides whether a clear public-repo check is useful; wait for that read.
    const key = repo ? `${repo.owner}/${repo.name}#${repo.branch ?? ""}` : "";
    if (!repo || who === undefined || autoImportKey === key) return;
    const timer = setTimeout(() => { autoImportKey = key; void go(); }, 0);
    return () => clearTimeout(timer);
  }, [repo, who, go]);

  useEffect(() => {
    // An unauthenticated 404 asked for GitHub. A successful connection picks the import back up.
    if (!who || !retryOnConnect.current) return;
    const timer = setTimeout(() => { retryOnConnect.current = false; void go(); }, 0);
    return () => clearTimeout(timer);
  }, [who, go]);

  if (done) return <GithubImportSuccess result={done} onOpen={() => openSource(null)} />;

  return (
    <>
      <DialogHeader>
        <DialogTitle>New from GitHub repo</DialogTitle>
        <DialogDescription>Its files at {repo?.branch ?? "the default branch"}, copied into a new project in this tab's Linux. Push sends changes back as a commit.</DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-3">
        {(who === null || (app && !app.installationId)) && (
          <div className="space-y-2">
            <p className={cn("text-xs text-muted-foreground", authNeeded && "font-medium text-foreground")}>{authNeeded ? "This may be a private repository. Connect GitHub to open it." : "Connect GitHub to pick from your repositories, or paste a public one's URL."}</p>
            <GithubAccount compact />
          </div>
        )}
        {authNeeded && who && (
          <div className="rounded-lg border bg-surface/50 px-3 py-2.5 text-xs text-muted-foreground">
            GitHub still can't open this repository. Check that the account and Noveo app can access it.
            {app?.installationId && <> <TextLink href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener">Review repositories</TextLink></>}
          </div>
        )}
        <Input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setPicked(null); }}
          placeholder={who ? "Search your repositories, or paste a URL" : "https://github.com/owner/repo"}
          spellCheck={false}
          className="h-8 text-ui"
          disabled={busy}
        />
        {who && (
          <div className="h-56 overflow-y-auto rounded-md border p-1">
            {!repos && !error && <p className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-muted-foreground"><Spinner className="size-3" /> Loading repositories…</p>}
            {repos && !filtered.length && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                {pasted ? `Import ${pasted.owner}/${pasted.name} from the URL.` : app && !repos.length ? "Your Noveo app has no repositories yet." : "No repository matches."}
                {app?.installationId && !pasted && (
                  <> <TextLink href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener">Add repositories</TextLink></>
                )}
              </p>
            )}
            {filtered.map((r) => (
              <button type="button"
                key={r.fullName}
                disabled={busy}
                onClick={() => setPicked({ owner: r.owner, name: r.name, label: r.fullName })}
                className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent", picked?.label === r.fullName && "bg-accent")}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-ui">{r.fullName}{r.private && <Lock className="size-3 shrink-0 text-muted-foreground" />}</div>
                  {r.description && <div className="truncate text-2xs text-muted-foreground">{r.description}</div>}
                </div>
                <span className="shrink-0 text-2xs text-muted-foreground">{ago(r.updatedAt)}</span>
              </button>
            ))}
          </div>
        )}
        <LogView lines={lines} error={error} />
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" disabled={busy} onClick={() => openSource(null)}>Cancel</Button>
        <Button disabled={busy || (!picked && !pasted)} onClick={() => void go()}>
          {busy && <Spinner />} {picked ? `Import ${picked.label}` : pasted ? `Import ${pasted.owner}/${pasted.name}` : "Import"}
        </Button>
      </DialogFooter>
    </>
  );
}
