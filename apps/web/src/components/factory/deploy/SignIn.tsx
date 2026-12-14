import { useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deployNet } from "@/deploy";
import {
  CLOUDFLARE_WARNING, cloudflareSignIn, cloudflareSignInKnown, cloudflareSignInReady, RAILWAY_WARNING, railwayCliSignIn, railwaySignIn, railwaySignInAvailable, railwayUsesCli,
} from "@/deploy/signIn";
import type { CredentialProvider } from "@/deploy/store";
import type { OAuthWarning } from "@/ui/oauth";
import { reserveTab } from "@/ui/signInTab";
import { OAuthWarningDialog } from "../OAuthWarningDialog";
import { Spinner } from "@/components/ui/spinner";

/** Whether a provider offers a sign-in here: Railway with Noveo's app, Cloudflare with a paired Relay that can catch wrangler's return. */
function useAvailable(provider: CredentialProvider): boolean {
  const [cf, setCf] = useState(() => cloudflareSignInKnown() ?? false);
  useEffect(() => {
    if (provider !== "cloudflare") return;
    let live = true;
    void cloudflareSignInReady().then((ok) => live && setCf(ok));
    return () => { live = false; };
  }, [provider]);
  return provider === "railway" ? railwaySignInAvailable() : provider === "cloudflare" && cf;
}

/**
 * "Sign in with …" above the token field (ConnectForm), the first way offered; pasting a token
 * is the second. Nothing when the provider can't. Cloudflare's goes through wrangler's client,
 * so it starts only after its notice (CLOUDFLARE_WARNING): opt-in, never on its own.
 */
/** `onNotice`: show the notice as a page of the surrounding dialog (Publish); `go` starts the sign-in from its Continue click. Without it, a dialog of its own. */
export function DeploySignIn({ provider, onNotice }: { provider: CredentialProvider; onNotice?: (warning: OAuthWarning, go: () => void) => void }) {
  const available = useAvailable(provider);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  /** The Railway CLI's device code, shown while the visitor confirms it at Railway. */
  const [code, setCode] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [shownFor, setShownFor] = useState(provider);
  if (shownFor !== provider) { setShownFor(provider); setError(null); setWarning(false); setCode(null); }
  useEffect(() => () => abort.current?.abort(), [provider]);

  if (!available) return null;
  const label = provider === "cloudflare" ? "Cloudflare" : "Railway";
  // An unofficial sign-in (a CLI's client) starts only after its notice.
  const notice = provider === "cloudflare" ? CLOUDFLARE_WARNING : provider === "railway" && railwayUsesCli() ? RAILWAY_WARNING : null;

  // Runs inside the click: the sign-in page opens before any await, or it is blocked as a pop-up.
  function begin() {
    setWarning(false);
    setError(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    const net = deployNet();
    let run: Promise<void>;
    setCode(null);
    if (provider === "cloudflare") {
      const tab = reserveTab();
      run = cloudflareSignIn(net, tab, ctl.signal).catch((e) => { tab.drop(); throw e; });
    } else if (railwayUsesCli()) {
      const tab = reserveTab();
      run = railwayCliSignIn(net, tab, ctl.signal, setCode).catch((e) => { tab.drop(); throw e; });
    } else {
      run = railwaySignIn(net, ctl.signal);
    }
    run.catch((e) => {
      if ((e as Error)?.name === "AbortError" || ctl.signal.aborted) return;
      setError({ message: (e as Error).message, hint: (e as { hint?: string }).hint });
    }).finally(() => { if (abort.current === ctl) { abort.current = null; setBusy(false); setCode(null); } });
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className="w-full gap-2" disabled={busy} onClick={() => (!notice ? begin() : onNotice ? onNotice(notice, begin) : setWarning(true))}>
        {busy && <Spinner />} Sign in with {label}
      </Button>
      {busy && (
        <p className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{code ? <>Confirm the code <span className="font-mono text-foreground">{code}</span> at {label}.</> : `Finish signing in at ${label}.`}</span>
          <Button size="inline" type="button" variant="quiet" onClick={cancel}>Cancel</Button>
        </p>
      )}
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3 shrink-0" />
          <span>{error.message}{error.hint && <span className="block text-muted-foreground">{error.hint}</span>}</span>
        </p>
      )}
      <Divider>or paste a token</Divider>
      {warning && notice && <OAuthWarningDialog warning={notice} onCancel={() => setWarning(false)} onAccept={begin} />}
    </div>
  );
}

export function Divider({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-2xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />{children}<span className="h-px flex-1 bg-border" />
    </div>
  );
}
