import { useEffect, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { getRepo, listRepos, parseRepo, statusOf, type Repo } from "@/github";
import { importRepo } from "@/importDir";
import { openSource, useSourceDialog } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { GithubAccount, useGithub } from "./GithubAccount";
import { PushWizard } from "./GithubPush";
import { installationSettingsUrl } from "@/githubApp";
import { Spinner } from "@/components/ui/spinner";

/** Lines of a running import or push. */
export function useLog() {
  const [lines, setLines] = useState<string[]>([]);
  return { lines, log: (l: string) => setLines((x) => [...x, l]), clear: () => setLines([]) };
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
        <DialogContent className="sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
          <PushWizard setWorking={setWorking} />
        </DialogContent>
      ) : (
        <DialogContent size="lg">
          {kind === "github" && <AccountPane />}
          {kind === "import-github" && <ImportPane setWorking={setWorking} />}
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
