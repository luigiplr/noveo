// "Sign in with GitHub" for GithubAccount: GitHub's device code sign-in (src/githubSignIn.ts).
// Offered only when the Noveo Network extension or a paired Noveo Relay can make GitHub's
// sign-in requests. Through gh's client it starts only after GITHUB_WARNING: opt-in, never on its own.
import { useEffect, useRef, useState } from "react";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useReachBlocked } from "@/deploy/reach";
import { signInWithDevice } from "@/github";
import { GITHUB_WARNING, githubUsesCli } from "@/githubSignIn";
import { reserveTab } from "@/ui/signInTab";
import { OAuthWarningDialog } from "./OAuthWarningDialog";

/** The last answer, so the button doesn't pop in each time the pane opens. */
let reachKnown = false;

/** The sign-in's state and its start, for the button GithubAccount draws; `active` while GitHub isn't connected. */
export function useGithubSignIn(active: boolean) {
  const { ok } = useReachBlocked(active);
  useEffect(() => { if (ok !== undefined) reachKnown = ok; }, [ok]);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // Runs inside the click: the tab opens before any await, or it is blocked as a pop-up.
  function begin() {
    setWarning(false);
    setError(null);
    setCode(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    const tab = reserveTab();
    signInWithDevice(tab, ctl.signal, setCode)
      .catch((e: unknown) => {
        tab.drop();
        if ((e as Error)?.name === "AbortError" || ctl.signal.aborted) return;
        setError((e as Error).message);
      })
      .finally(() => { if (abort.current === ctl) { abort.current = null; setBusy(false); setCode(null); } });
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setCode(null);
  }

  return {
    available: active && (ok ?? reachKnown),
    /** Noveo's own client: the sign-in leads. gh's: it follows the app, behind its notice. */
    official: !githubUsesCli(),
    busy, code, error,
    start: () => (githubUsesCli() ? setWarning(true) : begin()),
    cancel,
    notice: warning ? <OAuthWarningDialog warning={GITHUB_WARNING} onCancel={() => setWarning(false)} onAccept={begin} /> : null,
  };
}

/** While waiting: the code to enter at GitHub, with Copy and Cancel. Errors otherwise. */
export function GithubSignInStatus({ busy, code, error, cancel }: { busy: boolean; code: string | null; error: string | null; cancel: () => void }) {
  if (busy) return (
    <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{code ? <>Enter the code <span className="font-mono text-foreground">{code}</span> at GitHub.</> : "Starting the sign-in…"}</span>
      <span className="flex shrink-0 gap-2">
        {code && <Button size="inline" type="button" variant="quiet" onClick={() => void navigator.clipboard.writeText(code).then(() => toast.success("Code copied"), () => {})}>Copy</Button>}
        <Button size="inline" type="button" variant="quiet" onClick={cancel}>Cancel</Button>
      </span>
    </p>
  );
  if (!error) return null;
  return (
    <p className="flex items-start gap-1.5 text-xs text-destructive">
      <CircleAlert className="mt-0.5 size-3 shrink-0" />
      <span>{error}</span>
    </p>
  );
}
