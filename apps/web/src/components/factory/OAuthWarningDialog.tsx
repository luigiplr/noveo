import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import type { OAuthWarning } from "@/ui/oauth";
import { useTheme } from "@/ui/theme";
import { Checkbox } from "@/components/ui/checkbox";

/** Explicit, informed consent before an experimental provider's unofficial sign-in. */
export function OAuthWarningDialog({ warning, onCancel, onAccept }: { warning: OAuthWarning; onCancel: () => void; onAccept: () => void }) {
  const [accepted, setAccepted] = useState(false);
  // A new warning starts unchecked.
  const [shown, setShown] = useState(warning);
  if (shown !== warning) {
    setShown(warning);
    setAccepted(false);
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent nested size="sm" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogMedia className="h-32 bg-warn/[0.03]"><WarningPicture className="absolute inset-0" /></DialogMedia>
        <DialogHeader>
          <DialogTitle>{warning.title}</DialogTitle>
          <DialogDescription className="sr-only">What to know before you sign in.</DialogDescription>
        </DialogHeader>
        <DialogBody>
        <ul className="space-y-2 text-ui leading-relaxed text-muted-foreground">
          {warning.points.map((point, i) => (
            <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-[0.6em] size-1 shrink-0 rounded-full bg-warn" />{point}</li>
          ))}
        </ul>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-ui leading-relaxed font-medium has-data-[state=checked]:border-warn/50 has-data-[state=checked]:bg-warn/5">
          <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5" autoFocus />
          <span>{warning.acknowledge}</span>
        </label>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button disabled={!accepted} onClick={onAccept}>{warning.confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
