import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OAuthWarning } from "@/ui/oauth";
import { useTheme } from "@/ui/theme";

/** Explicit, informed consent before an experimental provider's unofficial sign-in. */
export function OAuthWarningDialog({ warning, onCancel, onAccept }: { warning: OAuthWarning; onCancel: () => void; onAccept: () => void }) {
  const [accepted, setAccepted] = useState(false);
  useEffect(() => setAccepted(false), [warning]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] grid-cols-[minmax(0,1fr)] gap-4 overflow-hidden sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <WarningPicture />
        <DialogHeader>
          <DialogTitle className="text-[16px]">{warning.title}</DialogTitle>
          <DialogDescription className="sr-only">What to know before you sign in.</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-[13px] leading-relaxed text-muted-foreground">
          {warning.points.map((point, i) => (
            <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-[0.6em] size-1 shrink-0 rounded-full bg-warn" />{point}</li>
          ))}
        </ul>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] leading-relaxed font-medium has-[:checked]:border-warn/50 has-[:checked]:bg-warn/5">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-current" autoFocus />
          <span>{warning.acknowledge}</span>
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button disabled={!accepted} onClick={onAccept}>{warning.confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The warning triangle in points (warningScene.ts), loaded with the dialog. Nothing without WebGL. */
export function WarningPicture({ className }: { className?: string }) {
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
  return <div ref={box} aria-hidden className={className ?? "relative -mx-6 -mt-6 h-32 border-b bg-warn/[0.03] [mask-image:linear-gradient(to_bottom,black_75%,transparent)]"} />;
}
