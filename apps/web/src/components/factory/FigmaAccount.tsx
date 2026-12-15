// Settings → Figma: a pasted personal access token, so figma_frame (src/tools/figma.ts) can read
// the visitor's frames. Figma's OAuth needs a client secret and its remote MCP server only takes
// clients Figma has approved, so a token is the way a browser tab can do it on its own. The
// token is checked with Figma, kept in this browser's IndexedDB (src/figma/account.ts), and
// sent only to api.figma.com, from this tab.
import { useEffect, useState } from "react";
import LogOut from "lucide-react/icons/log-out";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { SecretInput } from "@/components/ui/secret-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { ExternalLink } from "@/components/ui/text-link";
import { connectFigma, forgetFigma, loadFigma, onFigmaChange, type FigmaAccount as Account } from "@/figma/account";

/** Figma's help page on making a personal access token. */
const TOKEN_HELP = "https://help.figma.com/hc/en-us/articles/8085703771159-Manage-personal-access-tokens";

/** The saved account, live; undefined while it is read, null when there is none. */
export function useFigma(): Account | null | undefined {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const read = () => void loadFigma().then((a) => live && setAccount(a ?? null));
    read();
    const off = onFigmaChange(read);
    return () => { live = false; off(); };
  }, []);
  return account;
}

export function FigmaAccount() {
  const account = useFigma();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await connectFigma(token);
      setToken("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (account === undefined) return <Skeleton className="h-12 rounded-lg" />;

  if (account) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
          <StatusDot tone="ok" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-ui font-medium">{account.handle ? `Connected as ${account.handle}` : "Connected"}</p>
            <p className="truncate text-xs text-muted-foreground">The agent can read frames you share with it</p>
          </div>
          {confirm ? (
            <span className="flex shrink-0 items-center gap-1">
              <Button size="xs" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => { setConfirm(false); void forgetFigma(); }}>Forget token</Button>
              <Button size="xs" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
            </span>
          ) : (
            <Button size="xs" variant="ghost" className="shrink-0 gap-1.5 text-muted-foreground" onClick={() => setConfirm(true)}>
              <LogOut /> Disconnect
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">The token stays in this browser. To stop it working everywhere, revoke it in Figma.</p>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (token.trim() && !busy) void connect(); }}>
      <Field data-invalid={!!error}>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="figma-token">Personal access token</FieldLabel>
          <ExternalLink href={TOKEN_HELP}>Get a token</ExternalLink>
        </div>
        <SecretInput id="figma-token" noun="token" value={token} placeholder="figd_…" aria-invalid={!!error} onChange={(e) => { setToken(e.target.value); setError(null); }} />
        {error ? <FieldError>{error}</FieldError> : (
          <FieldDescription>Give it read access to file content. It stays in this browser, and calls go straight from this tab to Figma.</FieldDescription>
        )}
      </Field>
      <Button type="submit" disabled={!token.trim() || busy} className="gap-1.5">
        {busy && <Spinner />} Connect
      </Button>
    </form>
  );
}
