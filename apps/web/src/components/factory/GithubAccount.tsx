import { useEffect, useState } from "react";
import ExternalLink from "lucide-react/icons/external-link";
import LogOut from "lucide-react/icons/log-out";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { connectApp, disconnect, findAppInstall, githubMode, hasKeptApp, installApp, loadGithub, onGithubChange, signInWithToken, type GithubAccount as Account, type GithubMode } from "@/github";
import { installationSettingsUrl } from "@/githubApp";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { usePopupTask } from "@/ui/usePopupTask";
import { GithubSignInStatus, useGithubSignIn } from "./GithubSignIn";

/** The account and how it is connected (the app, and whether it has repositories), live. */
export function useGithub(): { account: Account; mode: GithubMode } | null | undefined {
  const [v, setV] = useState<{ account: Account; mode: GithubMode } | null | undefined>(undefined);
  useEffect(() => {
    const read = () => void loadGithub().then((s) => setV(s ? { account: s.account, mode: githubMode() } : null));
    read();
    return onGithubChange(read);
  }, []);
  return v;
}

export function Avatar({ account, className = "size-7" }: { account: Account; className?: string }) {
  return <img src={`${account.avatarUrl}${account.avatarUrl.includes("?") ? "&" : "?"}s=64`} crossOrigin="anonymous" alt="" className={`${className} shrink-0 rounded-full bg-muted`} />;
}

/** A fine-grained token with these permissions does everything here. */
const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

/** GitHub's page of the OAuth apps a user has signed in to, to revoke one. */
const APPLICATIONS_URL = "https://github.com/settings/applications";

/**
 * Connect GitHub: the visitor's own GitHub App, made from a manifest and installed on the
 * repositories they pick (src/githubApp.ts), or a pasted fine-grained token. With the Noveo
 * Network extension or a paired Relay, also GitHub's device code sign-in (GithubSignIn.tsx):
 * GitHub's sign-in requests don't allow a browser tab, and Noveo has no server to make them.
 */
export function GithubAccount({ compact }: { compact?: boolean }) {
  const gh = useGithub();
  // GitHub's app pages open in a pop-up: the shared pop-up task spins, cancels and never sticks (src/ui/usePopupTask.ts).
  const task = usePopupTask();
  const busy = task.busy as "create" | "install" | "find" | null;
  const error = task.failure;
  const [useTokenForm, setUseTokenForm] = useState(false);
  const signIn = useGithubSignIn(gh === null && !useTokenForm);
  // An app from before a Disconnect: Connect reuses it (and finds its install) instead of making another.
  const [kept, setKept] = useState(false);
  useEffect(() => { if (gh === null) void hasKeptApp().then(setKept); }, [gh]);

  const cancel = busy === "create" || busy === "install"
    ? <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={task.cancel}>Cancel</Button>
    : null;

  if (gh === undefined) return <Skeleton className="h-12 rounded-lg" />;

  if (gh) {
    const { account: who, mode } = gh;
    const app = mode?.kind === "app" ? mode : null;
    const waiting = app && !app.installationId;
    function forget() {
      void disconnect();
      if (app) toast("GitHub disconnected", {
        description: "Connect again to use the same app. To remove it for good, delete it on GitHub.",
        action: { label: "Open", onClick: () => window.open(`${app.app.htmlUrl.replace("/apps/", "/settings/apps/")}/advanced`, "_blank", "noopener") },
      });
      else if (mode?.kind === "token" && mode.signedIn) toast("GitHub disconnected", {
        description: "The sign-in still works on GitHub. Revoke it there if you don't need it.",
        action: { label: "Open", onClick: () => window.open(APPLICATIONS_URL, "_blank", "noopener") },
      });
    }
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
          <Avatar account={who} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-ui font-medium">{who.name ?? who.login}</p>
            <p className="truncate text-xs text-muted-foreground">
              @{who.login} · {waiting ? "choose repositories to finish" : app ? "through your Noveo app" : "import and push use this account"}
            </p>
          </div>
          {app?.installationId && (
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" asChild>
              <a href={installationSettingsUrl(app.installationId)} target="_blank" rel="noopener">Repositories <ExternalLink className="size-3" /></a>
            </Button>
          )}
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={forget}>
            <LogOut className="size-3.5" /> Disconnect
          </Button>
        </div>
        {waiting && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="h-8 gap-1.5" disabled={!!busy} onClick={() => task.run("install", installApp)}>
              {busy === "install" ? <Spinner /> : <GithubMark className="size-3.5" />} Choose repositories
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" disabled={!!busy} onClick={() => task.run("find", async () => { if (!(await findAppInstall())) throw new Error("Noveo can't see any yet. Choose repositories on GitHub first."); })}>
              {busy === "find" && <Spinner />} Done, check again
            </Button>
            {cancel}
          </div>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  if (useTokenForm) return <TokenForm compact={compact} onBack={() => setUseTokenForm(false)} />;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {/* Noveo's own sign-in leads; gh's follows the app, opt-in. */}
        {signIn.available && signIn.official && <SignInButton signIn={signIn} primary disabled={!!busy} />}
        <Button size="sm" variant={signIn.available && signIn.official ? "outline" : "default"} className="h-8 gap-1.5" disabled={!!busy || signIn.busy} onClick={() => task.run("create", connectApp)}>
          {busy === "create" ? <Spinner /> : <GithubMark className="size-3.5" />} {kept ? "Connect GitHub again" : signIn.available && signIn.official ? "Make a Noveo app" : "Connect GitHub"}
        </Button>
        {signIn.available && !signIn.official && <SignInButton signIn={signIn} disabled={!!busy} />}
        {cancel}
      </div>
      <GithubSignInStatus busy={signIn.busy} code={signIn.code} error={signIn.error} cancel={signIn.cancel} />
      {signIn.notice}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-2xs leading-relaxed text-muted-foreground">
        {kept ? "Uses the Noveo app you made before, and the repositories you gave it." : "GitHub makes a private Noveo app in your account, and you choose which repositories it can use."} Its key stays in this browser.{" "}
        <Button size="inline" variant="link" className="text-2xs text-foreground underline underline-offset-2" onClick={() => setUseTokenForm(true)}>Use a token instead</Button>
      </p>
    </div>
  );
}

function SignInButton({ signIn, primary, disabled }: { signIn: ReturnType<typeof useGithubSignIn>; primary?: boolean; disabled: boolean }) {
  return (
    <Button size="sm" variant={primary ? "default" : "outline"} className="h-8 gap-1.5" disabled={disabled || signIn.busy} onClick={signIn.start}>
      {signIn.busy ? <Spinner /> : primary && <GithubMark className="size-3.5" />} Sign in with GitHub
    </Button>
  );
}

/** The fallback: a pasted fine-grained token, checked against /user. */
function TokenForm({ compact, onBack }: { compact?: boolean; onBack: () => void }) {
  const [pat, setPat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try { await signInWithToken(pat); setPat(""); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <Input
          type="password"
          value={pat}
          onChange={(e) => setPat(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && pat.trim()) void connect(); }}
          placeholder="github_pat_…"
          autoComplete="off"
          spellCheck={false}
          aria-label="GitHub token"
          autoFocus
          className="h-8 flex-1 font-mono text-xs"
        />
        <Button size="sm" className="h-8 gap-1.5" disabled={!pat.trim() || busy} onClick={() => void connect()}>
          {busy ? <Spinner /> : <GithubMark className="size-3.5" />} Connect
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-2xs leading-relaxed text-muted-foreground">
        <TextLink className="inline-flex items-center gap-0.5" target="_blank" rel="noopener" href={TOKEN_URL}>
          Make a fine-grained token <ExternalLink className="size-2.5" />
        </TextLink>{" "}
        with Contents (read and write){compact ? "" : ", plus Administration (read and write) to create repositories"}. It stays in this browser.{" "}
        <Button size="inline" variant="link" className="text-2xs text-foreground underline underline-offset-2" onClick={onBack}>Back</Button>
      </p>
    </div>
  );
}

/** GitHub's mark (the Invertocat), drawn in currentColor. */
export function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
