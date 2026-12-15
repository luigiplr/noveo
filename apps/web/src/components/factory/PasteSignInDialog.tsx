// A copy-code sign-in (Anthropic), stepped through in one dialog (Stepper): its warning to accept,
// the extension or Relay app to connect when the provider needs one (its sign-in and model calls
// can't come from a page; the same NetworkWays as Settings → Network), the provider opened in a
// new tab (that click opens it, so the browser lets it), and the code it shows pasted here.
// OAuthAccount runs the flow; this only shows it. A wide dialog with the steps down the left and a
// picture over each: the warning, the network (its wall gone once Noveo is connected), and the
// sign-in itself going between the two tabs.
import { useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import ExternalLink from "lucide-react/icons/external-link";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EXTENSION_OFFERED, extensionPresent } from "@/extension";
import { relayHealthy } from "@/relay";
import type { OAuthWarning } from "@/ui/oauth";
import { NetworkPicture, NetworkWays } from "./NetworkWays";
import { WarningPicture } from "./OAuthWarningDialog";
import { SignInPicture } from "./SignInPicture";
import { Stepper, type Step } from "./Stepper";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/checkbox";

export function PasteSignInDialog({ label, pastes = "code", warning, needsNetwork = false, opened, url, placeholder, value, onValue, onOpen, onFinish, onCancel, finishing, failure }: {
  label: string;
  /** What comes back: a code the page shows, or the address of a page that doesn't load. */
  pastes?: "code" | "address";
  /** An unofficial sign-in's warning: accepting it is the first step. */
  warning?: OAuthWarning;
  /** The provider only works through the extension or the Relay app: connecting one is a step. */
  needsNetwork?: boolean;
  /** The tab has been opened (the flow is waiting for the code). */
  opened: boolean;
  /** The sign-in page, to open again. */
  url?: string;
  placeholder?: string;
  value: string;
  onValue: (v: string) => void;
  onOpen: () => void;
  onFinish: () => void;
  onCancel: () => void;
  finishing: boolean;
  failure?: string | null;
}) {
  const [at, setAt] = useState(0);
  const [accepted, setAccepted] = useState(false);
  // null while checking; true once the extension or a paired Relay answers.
  const [net, setNet] = useState<boolean | null>(needsNetwork ? null : true);
  // Online already when the dialog opened: the step is left out. One connected along the way stays,
  // so the steps don't shift under the person.
  const [online, setOnline] = useState(false);
  useEffect(() => {
    if (!needsNetwork) return;
    void Promise.all([extensionPresent(), relayHealthy()]).then(([ext, relay]) => { setNet(ext || relay); setOnline(ext || relay); });
  }, [needsNetwork]);

  const steps: Step[] = [];
  if (warning) steps.push({
    id: "consent",
    title: warning.title,
    label: "Accept the risk",
    picture: <WarningPicture className="absolute inset-0 bg-warn/[0.03]" />,
    content: (
      <div className="space-y-3">
        <ul className="space-y-2 text-ui leading-relaxed text-muted-foreground">
          {warning.points.map((p, k) => <li key={k} className="flex gap-2.5"><span aria-hidden className="mt-[0.6em] size-1 shrink-0 rounded-full bg-warn" />{p}</li>)}
        </ul>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-ui leading-relaxed font-medium has-data-[state=checked]:border-warn/50 has-data-[state=checked]:bg-warn/5">
          <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5" />
          <span>{warning.acknowledge}</span>
        </label>
      </div>
    ),
    action: { label: "Continue", disabled: !accepted, onClick: () => setAt((i) => i + 1) },
  });
  if (needsNetwork && !online) steps.push({
    id: "network",
    title: net ? "Linux is online" : "Get Linux online",
    label: "Get online",
    // Once connected, the wall comes down; before, the cards' own picture shows each way.
    picture: net ? <NetworkPicture open connected className="absolute inset-0" /> : undefined,
    content: net === null ? (
      <p className="flex items-center gap-1.5 text-ui text-muted-foreground"><Spinner /> Checking</p>
    ) : net ? (
      <p className="flex items-center gap-2 rounded-lg bg-ok/10 px-3 py-2.5 text-ui text-ok"><Check className="size-4 shrink-0" /> Linux reaches the internet through {EXTENSION_OFFERED ? "the extension or the desktop app" : "the desktop app"}.</p>
    ) : (
      <div className="space-y-3">
        <p className="text-ui leading-relaxed text-muted-foreground">The Linux in this tab needs a way to the internet. Set up one of these relays. It runs on your machine, and nothing goes through our servers.</p>
        <NetworkWays compact onReady={() => { setNet(true); setAt((i) => i + 1); }} />
      </div>
    ),
    action: { label: "Next", disabled: !net, onClick: () => setAt((i) => i + 1) },
  });
  const openAt = steps.length;
  steps.push({
    id: "open",
    title: `Open ${label}`,
    picture: <SignInPicture className="absolute inset-0" />,
    content: (
      <ol className="space-y-2 text-ui leading-relaxed text-muted-foreground">
        {[`${label} opens in a new tab.`, ...(pastes === "address" ? ["Sign in there. It ends on a page that doesn't load.", "Copy that page's address and come back to this tab."] : ["Sign in there, and it shows you a code.", "Copy the code and come back to this tab."])].map((t, k) => (
          <li key={k} className="flex gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-2xs font-medium text-foreground tabular-nums">{k + 1}</span>{t}</li>
        ))}
      </ol>
    ),
    action: { label: <>Open {label} <ExternalLink className="size-3.5" /></>, onClick: () => { onOpen(); setAt(openAt + 1); } },
  });
  steps.push({
    id: "paste",
    title: pastes === "address" ? "Paste the address" : "Paste the code",
    picture: <SignInPicture className="absolute inset-0" />,
    content: (
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (opened && value.trim()) onFinish(); }}>
        <Input
          value={value} onChange={(e) => onValue(e.target.value)} placeholder={placeholder ?? (pastes === "address" ? "Paste the address" : "Paste the code")} spellCheck={false} autoComplete="off" autoFocus
          disabled={finishing} aria-label={pastes === "address" ? `${label} address` : `${label} code`} className="h-9 font-mono text-xs"
        />
        {failure ? <p className="text-xs text-destructive">{failure}</p> : (
          url && <a href={url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground">Didn't see the tab? Open it again <ExternalLink className="size-3" /></a>
        )}
      </form>
    ),
    // After a refused code the flow has ended: Back goes to the open step to start it again.
    action: opened
      ? { label: <>{finishing && <Spinner />} Connect</>, disabled: !value.trim() || finishing, onClick: onFinish }
      : { label: <>Open {label} again <ExternalLink className="size-3.5" /></>, onClick: onOpen },
    noBack: finishing,
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent nested className="sm:max-w-3xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle className="sr-only">Connect {label}</DialogTitle>
        <DialogDescription className="sr-only">Sign in to {label} in a few steps.</DialogDescription>
        <Stepper
          layout="rail" steps={steps} at={at} onAt={setAt} onCancel={onCancel}
          heading={<div className="space-y-1"><p className="text-title font-medium tracking-tight">Connect {label}</p><p className="text-xs leading-relaxed text-muted-foreground">Use your {label} account for the agent. About a minute.</p></div>}
        />
      </DialogContent>
    </Dialog>
  );
}
