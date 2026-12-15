// "Sign in with Supabase/Neon" above the Backend card's token field, the first way offered;
// pasting a token is the second. Supabase's is Noveo's own client; Neon's is neonctl's, so it
// starts only after its notice (NEON_WARNING) and only with a paired Relay that can catch its
// return (src/backend/oauth.ts). The tokens land in ./credential.ts, which the card listens to.
import { useEffect, useState } from "react";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { NEON_WARNING, neonSignIn, neonSignInKnown, neonSignInReady, supabaseSignIn } from "@/backend/oauth";
import { PROVIDER_LABEL, type BackendProvider } from "@/backend/format";
import { reserveTab } from "@/ui/signInTab";
import { OAuthWarningDialog } from "./OAuthWarningDialog";
import { Divider } from "./deploy/SignIn";
import { useLatest, usePopupTask } from "@/ui/usePopupTask";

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
  const [warning, setWarning] = useState(false);
  // The shared pop-up task: spins, cancels, and lets go if the sign-in is left unfinished (src/ui/usePopupTask.ts).
  const task = usePopupTask();
  const busy = !!task.busy;
  const error = task.error?.message ?? null;
  const cancel = task.cancel;
  const [shownFor, setShownFor] = useState(provider);
  if (shownFor !== provider) { setShownFor(provider); task.clear(); setWarning(false); }
  // Another provider, or gone: stop the last one's sign-in.
  const stop = useLatest(task.cancel);
  useEffect(() => () => stop.current(), [provider, stop]);

  if (!available) return null;
  const label = PROVIDER_LABEL[provider];

  // Runs inside the click: the sign-in page opens before any await, or it is blocked as a pop-up.
  function begin() {
    setWarning(false);
    if (provider === "neon") {
      const tab = reserveTab();
      task.run(provider, (signal) => neonSignIn(tab, signal).catch((e: unknown) => { tab.drop(); throw e; }));
    } else task.run(provider, supabaseSignIn);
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
