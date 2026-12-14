// An unofficial sign-in's notice as one page: its picture, what to know, what the visitor
// accepts, and Back or Continue. Reusable for any tool whose sign-in Noveo borrows (wrangler,
// Codex CLI, gh…): give the warning a `picture` (src/ui/oauth/types.ts) and show the page in a
// dialog (OAuthWarningDialog) or as a step of one (Publish). The band draws you, Noveo acting for
// you as that tool, and the provider (deploy/trio.ts); a warning without a picture gets the
// warning sign instead.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OAuthWarning } from "@/ui/oauth";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { LaunchBand } from "./deploy/LaunchBand";
import { signInTrio, type Trio } from "./deploy/trio";

/** The band's three marks for a warning with a picture. */
export const noticeTrio = (w: OAuthWarning): Trio | undefined => (w.picture ? signInTrio(w.picture) : undefined);

/** The picture, for a dialog's media slot. Publish draws its own (its band in "signin" mode). */
export function SignInNoticeBand({ warning, className }: { warning: OAuthWarning; className?: string }) {
  const trio = noticeTrio(warning);
  return trio
    ? <LaunchBand provider="noveo" mode="signin" trio={trio} className={className} />
    : <WarningPicture className={cn("relative bg-warn/[0.03]", className)} />;
}

/** The page: title, points, the acknowledgement (a line for a notice, a checkbox otherwise), and its footer. */
export function SignInNoticePage({ warning, onBack, onContinue, backLabel = "Cancel" }: { warning: OAuthWarning; onBack: () => void; onContinue: () => void; backLabel?: string }) {
  const notice = !!warning.notice;
  const [accepted, setAccepted] = useState(false);
  // A new warning starts unchecked.
  const [shown, setShown] = useState(warning);
  if (shown !== warning) { setShown(warning); setAccepted(false); }
  return (
    <>
      <DialogBody className="pt-5">
        <DialogHeader className="p-0 pr-6">
          <DialogTitle className="text-title">{warning.title}</DialogTitle>
          <DialogDescription className="sr-only">What to know before you sign in.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-ui leading-relaxed text-muted-foreground">
          {warning.points.map((point, i) => (
            <li key={i} className="flex gap-2.5"><span aria-hidden className={cn("mt-[0.6em] size-1 shrink-0 rounded-full", notice ? "bg-muted-foreground/60" : "bg-warn")} />{point}</li>
          ))}
        </ul>
        {notice ? <p className="text-xs text-muted-foreground">{warning.acknowledge}</p> : (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-ui leading-relaxed font-medium has-data-[state=checked]:border-warn/50 has-data-[state=checked]:bg-warn/5">
            <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5" autoFocus />
            <span>{warning.acknowledge}</span>
          </label>
        )}
      </DialogBody>
      <DialogFooter className="flex-row justify-end">
        <Button variant="ghost" onClick={onBack}>{backLabel}</Button>
        <Button disabled={!notice && !accepted} onClick={onContinue}>{warning.confirm}</Button>
      </DialogFooter>
    </>
  );
}

/** The warning triangle in points (warningScene.ts), loaded with the dialog. Nothing without WebGL. */
/** `className` places it: the dialog's media slot fills it; elsewhere give it a size. */
export function WarningPicture({ className }: { className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false, scene: { dispose(): void } | null = null;
    void import("./warningScene").then(({ createWarningScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene = createWarningScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), warn: v("--warn") });
      } catch (e) { console.warn("[warning] no picture without WebGL", e); }
    });
    return () => { gone = true; scene?.dispose(); };
  }, [resolved]);
  return <div ref={box} aria-hidden className={className} />;
}
