import { useEffect, useRef, useState } from "react";
import { Divider } from "./SignIn";
import { Check, CircleAlert, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OAuthWarningDialog } from "@/components/factory/OAuthWarningDialog";
import type { DeviceCode } from "@/ui/oauth";
import { reserveTab } from "@/ui/signInTab";
import { signInToVercel, VERCEL_SIGN_IN_WARNING } from "@/deploy/vercelSignIn";
import type { DeployError } from "@/deploy/types";
import { Spinner } from "@/components/ui/spinner";
import { TextLink } from "@/components/ui/text-link";

/** Deploy's opt-in Vercel sign-in (src/deploy/vercelSignIn.ts): the warning, then a device code.
 *  Once it is saved, the Deploy dialog swaps this form for the connected account. */
export function VercelSignIn() {
  const [warning, setWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // The warning's Continue is the click: the tab opens in it, before any await, or it is blocked.
  function begin() {
    setWarning(false);
    setError(null);
    setBusy(true);
    const tab = reserveTab();
    const ctrl = (abort.current = new AbortController());
    signInToVercel({ signal: ctrl.signal, onDeviceCode: (c) => { setCode(c); tab.go(c.verificationUrl); } })
      .catch((e: DeployError) => { if (e.name !== "AbortError" && !ctrl.signal.aborted) setError({ message: e.message, hint: e.hint }); })
      .finally(() => { tab.drop(); if (abort.current === ctrl) { abort.current = null; setBusy(false); setCode(null); } });
  }

  function copy(text: string) {
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); });
  }

  return (
    <>
      {code ? (
        <div className="rounded-lg border px-3 py-2.5">
          <p className="text-xs text-muted-foreground">Enter this code at Vercel</p>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="rounded-md bg-muted px-2.5 py-1 font-mono text-base tracking-[0.2em]">{code.userCode}</code>
            <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Copy the code" onClick={() => copy(code.userCode)}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
            <TextLink href={code.verificationUrl} target="_blank" rel="noopener" className="ml-auto inline-flex items-center gap-1 text-xs">
              Open Vercel <ExternalLink className="size-3" />
            </TextLink>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Spinner className="size-3" /> Waiting…
            <Button size="inline" type="button" variant="quiet" className="ml-auto" onClick={() => abort.current?.abort()}>Cancel</Button>
          </div>
        </div>
      ) : busy ? (
        <div className="flex h-8 items-center gap-1.5 text-xs text-muted-foreground">
          <Spinner className="size-3" /> Signing in…
          <Button size="inline" type="button" variant="quiet" className="ml-auto" onClick={() => abort.current?.abort()}>Cancel</Button>
        </div>
      ) : (
        <>
          <Divider>or</Divider>
          <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setWarning(true)}>Sign in with Vercel</Button>
        </>
      )}
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3 shrink-0" />
          <span>{error.message}{error.hint && <span className="block text-muted-foreground">{error.hint}</span>}</span>
        </p>
      )}
      {warning && <OAuthWarningDialog warning={VERCEL_SIGN_IN_WARNING} onCancel={() => setWarning(false)} onAccept={begin} />}
    </>
  );
}
