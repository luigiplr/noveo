import { useEffect, useState } from "react";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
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
import { useLatest, usePopupTask } from "@/ui/usePopupTask";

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
  const [warning, setWarning] = useState(false);
  /** The Railway CLI's device code, shown while the visitor confirms it at Railway. */
  const [code, setCode] = useState<string | null>(null);
  // The shared pop-up task (src/ui/usePopupTask.ts); a device code keeps it spinning while you go back and forth.
  const task = usePopupTask();
  const busy = !!task.busy;
  const error = task.error && { message: task.error.message, hint: (task.error as { hint?: string }).hint };
  const [shownFor, setShownFor] = useState(provider);
  if (shownFor !== provider) { setShownFor(provider); task.clear(); setWarning(false); setCode(null); }
  // Another provider, or gone: stop the last one's sign-in.
  const stop = useLatest(task.cancel);
  useEffect(() => () => stop.current(), [provider, stop]);

  if (!available) return null;
  const label = provider === "cloudflare" ? "Cloudflare" : "Railway";
  // An unofficial sign-in (a CLI's client) starts only after its notice.
  const notice = provider === "cloudflare" ? CLOUDFLARE_WARNING : provider === "railway" && railwayUsesCli() ? RAILWAY_WARNING : null;

  // Runs inside the click: the sign-in page opens before any await, or it is blocked as a pop-up.
  function begin() {
    setWarning(false);
    setCode(null);
    const net = deployNet();
    const cli = provider === "railway" && railwayUsesCli();
    task.run(provider, (signal) => {
      if (provider === "cloudflare") {
        const tab = reserveTab();
        return cloudflareSignIn(net, tab, signal).catch((e) => { tab.drop(); throw e; });
      }
      if (cli) {
        const tab = reserveTab();
        return railwayCliSignIn(net, tab, signal, setCode).catch((e) => { tab.drop(); throw e; });
      }
      return railwaySignIn(net, signal);
    }, undefined, { stay: cli });
  }

  const cancel = () => { task.cancel(); setCode(null); };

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
