// "Sign in with Supabase/Neon" above the Backend card's token field, the first way offered;
// pasting a token is the second. Supabase's is Noveo's own client; Neon's is neonctl's, so it
// starts only after its notice (NEON_WARNING) and only with a paired Relay that can catch its
// return (src/backend/oauth.ts). The tokens land in ./credential.ts, which the card listens to.
import { useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { NEON_WARNING, neonSignIn, neonSignInKnown, neonSignInReady, supabaseSignIn } from "@/backend/oauth";
import { PROVIDER_LABEL, type BackendProvider } from "@/backend/format";
import { reserveTab } from "@/ui/signInTab";
import { OAuthWarningDialog } from "./OAuthWarningDialog";
import { Divider } from "./deploy/SignIn";

/** Supabase's always; Neon's with a paired, running Relay that waits on its port. */
function useAvailable(provider: BackendProvider): boolean {
  const [neon, setNeon] = useState(() => neonSignInKnown() ?? false);
  useEffect(() => {
    if (provider !== "neon") return;
    let live = true;
    void neonSignInReady().then((ok) => live && setNeon(ok));
    return () => { live = false; };
  }, [provider]);
  return provider === "supabase" || neon;
}

export function BackendSignIn({ provider }: { provider: BackendProvider }) {
  const available = useAvailable(provider);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [shownFor, setShownFor] = useState(provider);
  if (shownFor !== provider) { setShownFor(provider); setError(null); setWarning(false); setBusy(false); }
  useEffect(() => () => abort.current?.abort(), [provider]);

  if (!available) return null;
  const label = PROVIDER_LABEL[provider];

  // Runs inside the click: the sign-in page opens before any await, or it is blocked as a pop-up.
  function begin() {
    setWarning(false);
    setError(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    let run: Promise<void>;
    if (provider === "neon") {
      const tab = reserveTab();
      run = neonSignIn(tab, ctl.signal).catch((e: unknown) => { tab.drop(); throw e; });
    } else {
      run = supabaseSignIn(ctl.signal);
    }
    run.catch((e: unknown) => {
      if ((e as Error)?.name === "AbortError" || ctl.signal.aborted) return;
      setError((e as Error).message);
    }).finally(() => { if (abort.current === ctl) { abort.current = null; setBusy(false); } });
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className="w-full gap-2" disabled={busy} onClick={() => (provider === "neon" ? setWarning(true) : begin())}>
        {busy && <Spinner />} Sign in with {label}
      </Button>
      {busy && (
        <p className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Finish signing in at {label}.</span>
          <Button size="inline" type="button" variant="quiet" onClick={cancel}>Cancel</Button>
        </p>
      )}
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      <Divider>{provider === "neon" ? "or paste an API key" : "or paste a token"}</Divider>
      {warning && <OAuthWarningDialog warning={NEON_WARNING} onCancel={() => setWarning(false)} onAccept={begin} />}
    </div>
  );
}
