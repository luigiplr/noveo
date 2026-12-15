import { useEffect, useEffectEvent, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import ExternalLink from "lucide-react/icons/external-link";
import LogOut from "lucide-react/icons/log-out";
import type { ChatgptDeviceSignIn, ChatgptSignIn } from "libfx/chatgpt";
import { Button } from "@/components/ui/button";
import { TextLink } from "@/components/ui/text-link";
import { Input } from "@/components/ui/input";
import { account, finishDevice, finishPaste, loadCredentials, onAccountChange, relayReady, signInViaRelay, signOut, startDevice, startPaste } from "@/ui/chatgpt";
import { reserveTab, type SignInTab } from "@/ui/signInTab";
import { errorText } from "@/ui/staleBuild";
import { Spinner } from "@/components/ui/spinner";

type Step =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "relay" }
  | { kind: "device"; device: ChatgptDeviceSignIn }
  | { kind: "paste"; signIn: ChatgptSignIn; busy?: boolean }
  | { kind: "error"; text: string };

/** Sign in with ChatGPT: through the paired Relay (OpenAI's page comes back to it), else a short code on OpenAI's site, or (when the account doesn't allow it) the pasted address. */
export function ChatgptAccount({ error, onChange }: { error?: string; onChange?: () => void }) {
  const [who, setWho] = useState<ReturnType<typeof account>>(null);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const changed = useEffectEvent(() => onChange?.());
  useEffect(() => {
    const read = () => void loadCredentials().then((c) => { setWho(account(c)); changed(); });
    read();
    const off = onAccountChange(read);
    return () => { off(); abort.current?.abort(); };
  }, []);

  async function begin() {
    setStep({ kind: "starting" });
    abort.current = new AbortController();
    // OpenAI's page opens with this click, not from a small link after: the tab goes there once its address is known.
    const tab = reserveTab();
    try { await run(tab); } finally { tab.drop(); }
  }

  async function run(tab: SignInTab) {
    if (await relayReady()) {
      setStep({ kind: "relay" });
      try {
        await signInViaRelay(abort.current!.signal, tab.go);
        setStep({ kind: "idle" });
      } catch (e) {
        if (!abort.current?.signal.aborted) setStep({ kind: "error", text: errorText(e) });
      }
      return;
    }
    try {
      const device = await startDevice();
      setStep({ kind: "device", device });
      tab.go(device.verificationUrl);
      abort.current = new AbortController();
      await finishDevice(device, abort.current.signal);
      setStep({ kind: "idle" });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "LIBFX_CHATGPT_DEVICE_CODE_UNAVAILABLE") {
        // The account or workspace doesn't allow device codes: the paste-the-address sign-in.
        try {
          const signIn = await startPaste();
          setStep({ kind: "paste", signIn });
          tab.go(signIn.url);
        } catch (e2) {
          setStep({ kind: "error", text: errorText(e2) });
        }
      } else if (!abort.current?.signal.aborted) {
        setStep({ kind: "error", text: code === "LIBFX_CHATGPT_DEVICE_CODE_EXPIRED" ? "Code expired. Try again." : (e as Error).message });
      }
    }
  }

  if (who && step.kind === "idle")
    return (
      <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
        <span className="grid size-7 place-items-center rounded-full bg-ok/15 text-ok"><Check className="size-3.5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-ui font-medium">{who.email ?? "Signed in with ChatGPT"}</p>
          <p className="text-xs text-muted-foreground">{who.plan ? `ChatGPT ${who.plan[0]!.toUpperCase()}${who.plan.slice(1)}` : "ChatGPT plan"}</p>
        </div>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => void signOut()}>
          <LogOut className="size-3.5" /> Sign out
        </Button>
      </div>
    );

  return (
    <div className="space-y-2">
      {step.kind === "device" ? (
        <div className="rounded-lg border px-3 py-3">
          <p className="text-xs text-muted-foreground">Enter this code at OpenAI:</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="rounded-md bg-muted px-3 py-1.5 font-mono text-lg tracking-[0.2em]">{step.device.userCode}</code>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Copy the code"
              onClick={() => void navigator.clipboard?.writeText(step.device.userCode).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); })}
            >
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
            <TextLink href={step.device.verificationUrl} target="_blank" rel="noopener" className="ml-auto flex items-center gap-1 text-xs">
              Open OpenAI <ExternalLink className="size-3" />
            </TextLink>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" /> Waiting…</p>
        </div>
      ) : step.kind === "relay" ? (
        <div className="flex items-center gap-2 rounded-lg border px-3 py-3 text-xs text-muted-foreground">
          <Spinner className="size-3" />
          <span className="flex-1">Finish signing in on OpenAI's page. Noveo Relay brings you back.</span>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { abort.current?.abort(); setStep({ kind: "idle" }); }}>Cancel</Button>
        </div>
      ) : step.kind === "paste" ? (
        <PasteStep signIn={step.signIn} onError={(text) => setStep({ kind: "error", text })} onDone={() => setStep({ kind: "idle" })} />
      ) : (
        <Button variant="outline" className="w-full gap-2" disabled={step.kind === "starting"} onClick={() => void begin()}>
          {step.kind === "starting" && <Spinner />} Sign in with ChatGPT
        </Button>
      )}
      {step.kind === "error" && <p className="text-xs text-destructive">{step.text}</p>}
      {error && step.kind === "idle" && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function PasteStep({ signIn, onDone, onError }: { signIn: ChatgptSignIn; onDone: () => void; onError: (t: string) => void }) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border px-3 py-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Sign in on the OpenAI tab that just opened, then paste the address of the page it lands on. <TextLink href={signIn.url} target="_blank" rel="noopener">Open it again</TextLink>
      </p>
      <div className="flex gap-1.5">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="http://localhost:1455/auth/callback?code=…" spellCheck={false} className="h-8 flex-1 font-mono text-xs" />
        <Button
          size="sm"
          className="h-8"
          disabled={!address.trim() || busy}
          onClick={async () => {
            setBusy(true);
            try { await finishPaste(signIn, address.trim()); onDone(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
          }}
        >
          {busy && <Spinner />} Finish
        </Button>
      </div>
    </div>
  );
}
