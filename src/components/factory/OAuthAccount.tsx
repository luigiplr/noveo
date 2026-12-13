import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DeviceCode, OAuthProvider } from "@/ui/oauth";

/** Sign in to a provider from the OAuth registry (src/ui/oauth): a pop-up, or a device code. */
export function OAuthAccount({ provider, error }: { provider: OAuthProvider; error?: string }) {
  const [status, setStatus] = useState(() => provider.status());
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setStatus(provider.status());
    const off = provider.onChange(() => setStatus(provider.status()));
    return () => { off(); abort.current?.abort(); };
  }, [provider]);

  // For a pop-up flow, start() must run in the click itself (it opens the window before any await).
  function signIn() {
    setFailure(null);
    setBusy(true);
    abort.current = new AbortController();
    provider
      .start({ signal: abort.current.signal, onDeviceCode: setCode })
      .then((s) => setStatus(s))
      .catch((e: Error) => { if (e.name !== "AbortError") setFailure(e.message); })
      .finally(() => { setBusy(false); setCode(null); });
  }

  if (status.signedIn)
    return (
      <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-ok/15 text-ok"><Check className="size-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium">{status.account ?? `Signed in to ${provider.label}`}</p>
          {status.detail && <p className="text-xs text-muted-foreground">{status.detail}</p>}
        </div>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => void provider.signOut()}>
          <LogOut className="size-3.5" /> Sign out
        </Button>
      </div>
    );

  return (
    <div className="space-y-2">
      {code ? (
        <div className="rounded-lg border px-3 py-3">
          <p className="text-xs text-muted-foreground">Enter this code at {provider.label}:</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="rounded-md bg-muted px-3 py-1.5 font-mono text-lg tracking-[0.2em]">{code.userCode}</code>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Copy the code"
              onClick={() => void navigator.clipboard?.writeText(code.userCode).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
            <a href={code.verificationUrl} target="_blank" rel="noopener" className="ml-auto flex items-center gap-1 text-xs text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground">
              Open {provider.label} <ExternalLink className="size-3" />
            </a>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Waiting…</p>
        </div>
      ) : (
        <Button variant="outline" className="w-full gap-2" disabled={busy} onClick={signIn}>
          {busy && <Loader2 className="size-3.5 animate-spin" />} Sign in with {provider.label}
        </Button>
      )}
      {busy && !code && (
        <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => abort.current?.abort()}>Cancel</button>
      )}
      {(failure || error) && <p className="text-xs text-destructive">{failure ?? error}</p>}
    </div>
  );
}
