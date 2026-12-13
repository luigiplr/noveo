import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OAuthWarning } from "@/ui/oauth";

/** Explicit, informed consent before an experimental provider's unofficial sign-in. */
export function OAuthWarningDialog({ warning, onCancel, onAccept }: { warning: OAuthWarning; onCancel: () => void; onAccept: () => void }) {
  const [accepted, setAccepted] = useState(false);
  useEffect(() => setAccepted(false), [warning]);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <span className="grid size-9 place-items-center rounded-lg border border-warn/40 bg-warn/10 text-warn"><TriangleAlert className="size-4.5" /></span>
          <DialogTitle className="text-[16px]">{warning.title}</DialogTitle>
          <DialogDescription>Read this before connecting your account.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-[13px] leading-relaxed">
          {warning.points.map((point, i) => <p key={i}>{point}</p>)}
        </div>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] leading-relaxed font-medium">
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-current" autoFocus />
          <span>{warning.acknowledge}</span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button disabled={!accepted} onClick={onAccept}>{warning.confirm}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
