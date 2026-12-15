import { useEffect, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import ExternalLink from "lucide-react/icons/external-link";
import LogOut from "lucide-react/icons/log-out";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { Input } from "@/components/ui/input";
import type { DeviceCode, OAuthProvider, PasteRequest } from "@/ui/oauth";
import { reserveTab } from "@/ui/signInTab";
import { useSignIn } from "@/ui/useSignIn";
import { errorText } from "@/ui/staleBuild";
import { OAuthWarningDialog } from "./OAuthWarningDialog";
import { PasteSignInDialog } from "./PasteSignInDialog";
import { relayRequired } from "@/ui/modelNetwork";
import { Spinner } from "@/components/ui/spinner";

/** Sign in to a provider from the OAuth registry (src/ui/oauth): a pop-up, device code, or pasted code. */
/** `autoStart`: chosen from the sign-in tiles, so it begins at once (with its warning first, if it has one). */
/** `onFlowEnd`: a sign-in that autoStart began has ended (signed in, or given up), for a caller showing only it. */
export function OAuthAccount({ provider, error, autoStart, onStarted, onFlowEnd }: { provider: OAuthProvider; error?: string; autoStart?: boolean; onStarted?: () => void; onFlowEnd?: (signedIn: boolean) => void }) {
  const [status, setStatus] = useState(() => provider.status());
  const [busy, setBusy] = useState(false);
  // Pop-up sign-ins go through the shared start (src/ui/useSignIn.ts): it lets go if the pop-up closes unfinished.
  const popup = useSignIn((_, st) => setStatus(st));
  const spinning = busy || popup.busy === provider.id;
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [paste, setPaste] = useState<PasteRequest | null>(null);
  const [pasteInput, setPasteInput] = useState("");
  const [warning, setWarning] = useState(false);
  // A copy-code sign-in runs in its own dialog of steps (PasteSignInDialog).
  const [guide, setGuide] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const pasteFlow = provider.flow === "paste";
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const pasteWait = useRef<{ resolve: (value: string) => void; reject: (error: Error) => void } | null>(null);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- reads the provider again as the subscription starts
    setStatus(provider.status());
    const off = provider.onChange(() => setStatus(provider.status()));
    return () => { off(); abort.current?.abort(); };
  }, [provider]);
  // A sign-in begun by autoStart ends when none of its dialogs is open any more.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStarted.current || guide || warning || code || paste) return;
    if (status.signedIn || !(busy || popup.busy === provider.id)) { autoStarted.current = false; onFlowEnd?.(status.signedIn); }
  }, [guide, warning, code, paste, busy, popup.busy, status.signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // From a tile: the warning straight away (its Accept is the click that opens the sign-in page).
  useEffect(() => {
    if (!autoStart || provider.status().signedIn) return;
    autoStarted.current = true;
    onStarted?.();
    // A copy-code sign-in steps through its warning in its own dialog.
    // oxlint-disable-next-line react/set-state-in-effect -- opens the first step along with onStarted, once per autoStart
    if (pasteFlow) setGuide(true);
    else if (provider.warning) setWarning(true);
  }, [autoStart, provider]); // eslint-disable-line react-hooks/exhaustive-deps

  function signIn() {
    if (pasteFlow) { setFailure(null); setGuide(true); return; }
    if (provider.warning) { setWarning(true); return; }
    begin();
  }

  /** Past the warning: a copy-code sign-in shows its steps first; the others start now. */
  function accepted() {
    setWarning(false);
    if (pasteFlow) { setFailure(null); setGuide(true); } else begin();
  }

  // For a pop-up flow, start() must run in the click itself (it opens the window before any await).
  function begin() {
    if (provider.flow === "popup") { setWarning(false); setFailure(null); popup.start(provider); return; }
    setWarning(false);
    setFailure(null);
    setBusy(true);
    abort.current = new AbortController();
    // The provider's page opens with this click, not from a small link after (popup flows open their own window).
    const tab = reserveTab(); // device and copy-code flows: the page opens from this click
    provider
      .start({
        signal: abort.current.signal,
        onDeviceCode: (c) => { setCode(c); tab?.go(c.verificationUrl); },
        onPaste: (request) => new Promise<string>((resolve, reject) => {
          tab?.go(request.url);
          pasteWait.current = { resolve, reject };
          setPasteInput("");
          setPaste(request);
          abort.current?.signal.addEventListener("abort", () => {
            setPaste(null);
            reject(new DOMException("Sign-in cancelled.", "AbortError"));
          }, { once: true });
        }),
      })
      .then((s) => { setStatus(s); setGuide(false); })
      .catch((e: Error) => { if (e.name !== "AbortError") setFailure(errorText(e)); })
      .finally(() => { tab?.drop(); setBusy(false); setFinishing(false); setCode(null); setPaste(null); pasteWait.current = null; });
  }

  function finishPaste() {
    const value = pasteInput.trim();
    if (!value || !pasteWait.current) return;
    setFinishing(true);
    pasteWait.current.resolve(value);
    pasteWait.current = null;
    // In the dialog the request stays shown until the exchange answers (a refusal says why there).
    if (!guide) setPaste(null);
  }

  function cancel() {
    popup.cancel();
    pasteWait.current?.reject(new DOMException("Sign-in cancelled.", "AbortError"));
    pasteWait.current = null;
    setPaste(null);
    setGuide(false);
    abort.current?.abort();
  }

  if (status.signedIn)
    return (
      <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-ok/15 text-ok"><Check className="size-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-ui font-medium">{status.account ?? `Signed in to ${provider.label}`}</p>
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
        {paste && !guide ? (
          <form className="space-y-2 rounded-lg border px-3 py-3" onSubmit={(e) => { e.preventDefault(); finishPaste(); }}>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Sign in on the {provider.label} tab that just opened, then paste the code it shows. <TextLink href={paste.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1">Open it again<ExternalLink className="size-3" /></TextLink>
            </p>
            <div className="flex gap-1.5">
              <Input autoFocus value={pasteInput} onChange={(e) => setPasteInput(e.target.value)} placeholder={paste.placeholder} spellCheck={false} className="h-8 flex-1 font-mono text-xs" />
              <Button size="sm" className="h-8" disabled={!pasteInput.trim()}>Finish</Button>
            </div>
            <Button size="inline" type="button" variant="quiet" onClick={cancel}>Cancel</Button>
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
              <TextLink href={code.verificationUrl} target="_blank" rel="noopener" className="ml-auto flex items-center gap-1 text-xs">
                Open {provider.label} <ExternalLink className="size-3" />
              </TextLink>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" /> Waiting…</p>
          </div>
        ) : (
          <Button variant="outline" className="w-full gap-2" disabled={busy} onClick={signIn}>
            {spinning && <Spinner />} Sign in with {provider.label}
          </Button>
        )}
        {spinning && !guide && !code && !paste && <Button size="inline" variant="quiet" onClick={cancel}>Cancel</Button>}
        {(failure || popup.failure || error) && <p className="text-xs text-destructive">{failure ?? popup.failure ?? error}</p>}
      </div>
      {warning && provider.warning && <OAuthWarningDialog warning={provider.warning} onCancel={() => setWarning(false)} onAccept={accepted} />}
      {guide && (
        <PasteSignInDialog
          label={provider.label} pastes={provider.pastes} warning={provider.warning} needsNetwork={relayRequired({ preset: provider.id })} opened={!!paste} url={paste?.url} placeholder={paste?.placeholder}
          value={pasteInput} onValue={setPasteInput} onOpen={begin} onFinish={finishPaste} onCancel={cancel}
          finishing={finishing} failure={failure}
        />
      )}
    </>
  );
}
