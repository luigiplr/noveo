import { useState, type SubmitEvent } from "react";
import { siGithub, siGoogle } from "simple-icons";
import { ArrowLeft, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MARKS } from "@/components/factory/providerMarks";
import { sendEmailCode, signInChatGPT, signInPasskey, signInSocial, verifyEmailCode, type SocialId } from "@/account/signIn";
import { cn } from "@/ui/utils";
import { Spinner } from "@/components/ui/spinner";

export function BrandMark({ path, className }: { path: string; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 shrink-0 fill-current", className)}><path d={path} /></svg>;
}

export const MARK_PATHS = { openai: MARKS.openai, github: siGithub.path, google: siGoogle.path } as const;

type Busy = "chatgpt" | SocialId | "email" | "code" | "passkey" | null;

/**
 * Sign in to a Noveo account (Pro's hosting and credits; Free never needs one). ChatGPT first,
 * then GitHub and Google, an emailed code, or a passkey. `onChatGPT` gets the chance to also use
 * the ChatGPT sign-in for the agent.
 */
export function SignInPanel({ title = "Sign in to Noveo", line, onChatGPT, className }: {
  /** `null` leaves the heading out, where the page already names it. */
  title?: string | null;
  line?: string;
  onChatGPT?: (useForAgent: () => Promise<void>) => void;
  className?: string;
}) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");

  async function run(step: Busy, fn: () => Promise<unknown>) {
    setBusy(step);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const send = (e?: SubmitEvent) => {
    e?.preventDefault();
    const to = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { setError("That doesn't look like an email address."); return; }
    void run("email", async () => { await sendEmailCode(to); setSentTo(to); setCode(""); });
  };
  const verify = (e?: SubmitEvent) => {
    e?.preventDefault();
    if (!sentTo || code.length !== 6) return;
    void run("code", () => verifyEmailCode(sentTo, code));
  };

  if (sentTo) {
    return (
      <form onSubmit={verify} className={cn("space-y-3", className)}>
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Check your email</h3>
          <p className="text-xs text-muted-foreground">We sent a 6-digit code to <span className="font-medium text-foreground">{sentTo}</span>. It works for 10 minutes.</p>
        </div>
        <Input
          aria-label="Code"
          value={code}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); setError(null); if (v.length === 6) void run("code", () => verifyEmailCode(sentTo, v)); }}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          placeholder="000000"
          className="h-11 text-center font-mono text-[20px] tracking-[0.5em]"
        />
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={() => { setSentTo(null); setError(null); }}>
            <ArrowLeft className="size-3.5" /> Different email
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" disabled={!!busy} onClick={() => send()}>Send again</Button>
            <Button type="submit" size="sm" disabled={code.length !== 6 || !!busy}>{busy === "code" && <Spinner />} Verify</Button>
          </div>
        </div>
      </form>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      {(title || line) && (
        <div className="space-y-1 pb-1.5">
          {title && <h3 className="text-sm font-medium">{title}</h3>}
          {line && <p className="text-xs leading-relaxed text-muted-foreground">{line}</p>}
        </div>
      )}
      <Button className="h-10 w-full" disabled={!!busy} onClick={() => void run("chatgpt", async () => { const r = await signInChatGPT(); onChatGPT?.(r.useForAgent); })}>
        {busy === "chatgpt" ? <Spinner className="size-4" /> : <BrandMark path={MARK_PATHS.openai} />} Continue with ChatGPT
      </Button>
      <div className="grid grid-cols-2 gap-2">
        {(["github", "google"] as const).map((p) => (
          <Button key={p} variant="outline" className="h-10" disabled={!!busy} onClick={() => void run(p, () => signInSocial(p))}>
            {busy === p ? <Spinner className="size-4" /> : <BrandMark path={MARK_PATHS[p]} />} {p === "github" ? "GitHub" : "Google"}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-2.5 py-1 text-2xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      <form onSubmit={send} className="flex gap-2">
        <Input aria-label="Email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} className="h-10 min-w-0 flex-1" />
        <Button type="submit" variant="outline" className="h-10" disabled={!!busy}>{busy === "email" && <Spinner />} Send code</Button>
      </form>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between border-t pt-2">
        <Button variant="ghost" size="sm" className="-ml-2 text-xs" disabled={!!busy} onClick={() => void run("passkey", () => signInPasskey())}>
          {busy === "passkey" ? <Spinner /> : <KeyRound className="size-3.5" />} Use a passkey
        </Button>
        <span className="text-2xs text-muted-foreground">
          <a href="/terms" className="hover:text-foreground">Terms</a> · <a href="/privacy" className="hover:text-foreground">Privacy</a>
        </span>
      </div>
    </div>
  );
}
