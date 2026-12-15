// The Chat with no working model yet (no source chosen, a key or sign-in missing): a calm
// card above the composer instead of an error, and send-time failures as a small banner
// with one way to fix them.
import AlertTriangle from "lucide-react/icons/triangle-exclamation-point";
import KeyRound from "lucide-react/icons/key-round";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import Unplug from "lucide-react/icons/unplug";
import WifiOff from "lucide-react/icons/wifi-off";
import X from "lucide-react/icons/x";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { redoLast, updateSettings, useFactory } from "@/ui/factory";
import { signInProviders } from "@/ui/oauth";
import { useSignIn } from "@/ui/useSignIn";
import { fromPreset } from "@/ui/settings";
import { setupOf, type Setup } from "./setupCheck";

export { setupOf, type Setup };
import { cn } from "@/ui/utils";
import { ProviderIcon } from "../ProviderIcon";
import { onOwnersAi, useCollab } from "@/collab/session";
import { openSettingsPage } from "../plugins/openSettings";
import { isCli } from "@/harness/catalog";
import { harnessFor, useHarnessState } from "@/harness/state";
import { routeFor } from "@/harness/launch";

export const useSetup = () => {
  const setup = setupOf(useFactory((s) => s.settings));
  const projectId = useFactory((s) => s.projectId);
  const selected = harnessFor(useHarnessState(), projectId);
  // In someone's session on their AI, there's nothing to set up here.
  const owners = useCollab(onOwnersAi);
  if (isCli(selected) && routeFor(selected)) return null;
  return owners ? null : setup;
};

/** Above the composer while no model is ready. */
export function SetupCard({ setup, waiting, onOpenSettings }: { setup: Setup; waiting?: string; onOpenSettings: () => void }) {
  // The shared sign-in start: it lets go if the pop-up is closed unfinished (src/ui/useSignIn.ts).
  const signIn = useSignIn((p) => updateSettings(fromPreset(p.id)));
  const busy = signIn.busy;
  // Vercel, ChatGPT and Anthropic. A pop-up sign-in starts here; ChatGPT's and Anthropic's
  // (unofficial, paste back a code) open Settings on their warning and steps.
  const all = signInProviders();
  const tiles = setup.preset === null ? ["oauth-vercel", "oauth-openai", "oauth-anthropic"].flatMap((id) => all.filter((p) => p.id === id)) : [];
  return (
    <div className="mb-2 rounded-2xl border bg-surface px-4 py-3.5" role="region" aria-label="Set up a model">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border bg-background text-foreground/80">
          {setup.preset ? <ProviderIcon id={setup.preset} /> : <KeyRound className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-ui font-medium">{setup.title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{setup.body}</p>
          {waiting && <p className="mt-1 text-xs text-muted-foreground">Waiting with it: {waiting}.</p>}
        </div>
        <Button size="sm" className="h-8 shrink-0 rounded-lg px-3" onClick={onOpenSettings}>Set up</Button>
      </div>
      {tiles.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
          {tiles.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-busy={busy === p.id}
              // Straight from the click: popup sign-ins need it (src/ui/useSignIn.ts).
              onClick={() => (p.flow === "popup" ? signIn.start(p) : openSettingsPage(`signin:${p.id}`))}
              className="flex h-8 items-center gap-2 rounded-lg border bg-background px-3 text-xs transition-colors hover:border-foreground/25 disabled:opacity-60"
            >
              <svg viewBox="0 0 24 24" className="size-3.5 fill-current" aria-hidden><path d={p.logo.path} /></svg>
              {busy === p.id ? "Signing in…" : `Sign in with ${p.label}`}
            </button>
          ))}
        </div>
      )}
      {signIn.failure && <p className="mt-2 text-xs text-destructive">{signIn.failure.split("\n")[0]}</p>}
    </div>
  );
}

type Fix = { label: string; icon: LucideIcon; run: "settings" | "retry" };

/** A failed turn or a refused send, sorted into what to do about it. */
function fixOf(text: string): { icon: LucideIcon; fix: Fix } {
  if (/sign-in has expired|sign in again/i.test(text)) return { icon: KeyRound, fix: { label: "Sign in again", icon: KeyRound, run: "settings" } };
  if (/key|401|403|unauthori[sz]ed|forbidden|sign in/i.test(text)) return { icon: KeyRound, fix: { label: "Check key", icon: KeyRound, run: "settings" } };
  if (/browser tab|couldn't reach|blocked|cors/i.test(text)) return { icon: Unplug, fix: { label: "Pick another model", icon: Unplug, run: "settings" } };
  if (/network|offline|timed? ?out|fetch/i.test(text)) return { icon: WifiOff, fix: { label: "Retry", icon: RotateCcw, run: "retry" } };
  return { icon: AlertTriangle, fix: { label: "Retry", icon: RotateCcw, run: "retry" } };
}

/** A send-time error: an icon, one line, a fix, and a way to dismiss it. */
export function ErrorBanner({ text, onOpenSettings, onDismiss, retry = true, className }: {
  text: string; onOpenSettings: () => void; onDismiss?: () => void; retry?: boolean; className?: string;
}) {
  const { icon: Icon, fix } = fixOf(text);
  const canFix = fix.run === "settings" || retry;
  return (
    <div className={cn("flex items-center gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 py-1.5 pr-1.5 pl-3 text-xs", className)} role="alert">
      <Icon className="size-3.5 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1 leading-snug text-foreground/90">{text}</span>
      {canFix && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 shrink-0 gap-1.5 rounded-lg px-2 text-xs"
          onClick={() => (fix.run === "settings" ? onOpenSettings() : void redoLast())}
        >
          <fix.icon className="size-3" /> {fix.label}
        </Button>
      )}
      {onDismiss && (
        <Button type="button" variant="ghost" size="icon" onClick={onDismiss} aria-label="Dismiss" className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground">
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
