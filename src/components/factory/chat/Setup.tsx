// The Chat with no working model yet (no source chosen, a key or sign-in missing): a calm
// card above the composer instead of an error, and send-time failures as a small banner
// with one way to fix them.
import { useState } from "react";
import { AlertTriangle, KeyRound, RotateCcw, Unplug, WifiOff, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { redoLast, updateSettings, useFactory } from "@/ui/factory";
import { signInProviders } from "@/ui/oauth";
import { useSignIn } from "@/ui/useSignIn";
import { fromPreset, type PresetId } from "@/ui/settings";
import { setupOf, type Setup } from "./setupCheck";

export { setupOf, type Setup };
import { cn } from "@/ui/utils";
import { ProviderIcon } from "../ProviderIcon";
import { onOwnersAi, useCollab } from "@/collab/session";

export const useSetup = () => {
  const setup = setupOf(useFactory((s) => s.settings));
  // In someone's session on their AI, there's nothing to set up here.
  const owners = useCollab(onOwnersAi);
  return owners ? null : setup;
};

/** Above the composer while no model is ready. */
export function SetupCard({ setup, waiting, onOpenSettings }: { setup: Setup; waiting?: string; onOpenSettings: () => void }) {
  // The shared sign-in start: it lets go if the pop-up is closed unfinished (src/ui/useSignIn.ts).
  const signIn = useSignIn((p) => updateSettings(fromPreset(p.id as PresetId)));
  const busy = signIn.busy;
  // One-click sign-ins: the ones that open a window (a device code needs Settings to show it).
  const tiles = setup.preset === null ? signInProviders().filter((p) => p.flow === "popup").slice(0, 3) : [];
  return (
    <div className="mb-2 rounded-2xl border bg-surface px-4 py-3.5" role="region" aria-label="Set up a model">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border bg-background text-foreground/80">
          {setup.preset ? <ProviderIcon id={setup.preset} /> : <KeyRound className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">{setup.title}</p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{setup.body}</p>
          {waiting && <p className="mt-1 text-[12px] text-muted-foreground">Waiting with it: {waiting}.</p>}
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
              onClick={() => signIn.start(p)}
              className="flex h-8 items-center gap-2 rounded-lg border bg-background px-3 text-[12.5px] transition-colors hover:border-foreground/25 disabled:opacity-60"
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
export function fixOf(text: string): { icon: LucideIcon; fix: Fix } {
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
    <div className={cn("flex items-center gap-2.5 rounded-xl border border-destructive/25 bg-destructive/5 py-1.5 pr-1.5 pl-3 text-[12.5px]", className)} role="alert">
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
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
