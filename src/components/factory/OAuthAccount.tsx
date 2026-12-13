import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DeviceCode, OAuthProvider, PasteRequest } from "@/ui/oauth";
import { OAuthWarningDialog } from "./OAuthWarningDialog";

/** Sign in to a provider from the OAuth registry (src/ui/oauth): a pop-up, device code, or pasted code. */
export function OAuthAccount({ provider, error }: { provider: OAuthProvider; error?: string }) {
  const [status, setStatus] = useState(() => provider.status());
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [paste, setPaste] = useState<PasteRequest | null>(null);
  const [pasteInput, setPasteInput] = useState("");
  const [warning, setWarning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const pasteWait = useRef<{ resolve: (value: string) => void; reject: (error: Error) => void } | null>(null);

  useEffect(() => {
    setStatus(provider.status());
    const off = provider.onChange(() => setStatus(provider.status()));
    return () => { off(); abort.current?.abort(); };
  }, [provider]);

  function signIn() {
    if (provider.warning) { setWarning(true); return; }
    begin();
  }

  // For a pop-up flow, start() must run in the click itself (it opens the window before any await).
  function begin() {
    setWarning(false);
    setFailure(null);
    setBusy(true);
    abort.current = new AbortController();
    provider
      .start({
        signal: abort.current.signal,
        onDeviceCode: setCode,
        onPaste: (request) => new Promise<string>((resolve, reject) => {
          pasteWait.current = { resolve, reject };
          setPasteInput("");
          setPaste(request);
          abort.current?.signal.addEventListener("abort", () => {
            setPaste(null);
            reject(new DOMException("Sign-in cancelled.", "AbortError"));
          }, { once: true });
        }),
      })
      .then((s) => setStatus(s))
      .catch((e: Error) => { if (e.name !== "AbortError") setFailure(e.message); })
      .finally(() => { setBusy(false); setCode(null); setPaste(null); pasteWait.current = null; });
  }

  function finishPaste() {
    const value = pasteInput.trim();
    if (!value || !pasteWait.current) return;
    pasteWait.current.resolve(value);
    pasteWait.current = null;
    setPaste(null);
  }

  function cancel() {
    pasteWait.current?.reject(new DOMException("Sign-in cancelled.", "AbortError"));
    pasteWait.current = null;
    setPaste(null);
    abort.current?.abort();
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
    <>
      <div className="space-y-2">
        {paste ? (
          <form className="space-y-2 rounded-lg border px-3 py-3" onSubmit={(e) => { e.preventDefault(); finishPaste(); }}>
            <p className="text-xs leading-relaxed text-muted-foreground">
              <a href={paste.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-foreground underline underline-offset-2">Sign in at {provider.label}<ExternalLink className="size-3" /></a>, then paste the authorization code it shows.
            </p>
            <div className="flex gap-1.5">
              <Input autoFocus value={pasteInput} onChange={(e) => setPasteInput(e.target.value)} placeholder={paste.placeholder} spellCheck={false} className="h-8 flex-1 font-mono text-[12px]" />
              <Button size="sm" className="h-8" disabled={!pasteInput.trim()}>Finish</Button>
            </div>
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={cancel}>Cancel</button>
          </form>
        ) : code ? (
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
        {busy && !code && !paste && <button className="text-xs text-muted-foreground hover:text-foreground" onClick={cancel}>Cancel</button>}
        {(failure || error) && <p className="text-xs text-destructive">{failure ?? error}</p>}
      </div>
      {warning && provider.warning && <OAuthWarningDialog warning={provider.warning} onCancel={() => setWarning(false)} onAccept={begin} />}
    </>
  );
}
