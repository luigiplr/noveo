import { Dialog, DialogContent, DialogMedia } from "@/components/ui/dialog";
import type { OAuthWarning } from "@/ui/oauth";
import { SignInNoticeBand, SignInNoticePage } from "./SignInNotice";

/**
 * Explicit, informed consent before an experimental provider's unofficial sign-in, as its own
 * dialog: the reusable notice page (SignInNotice.tsx) with its picture above.
 */
export function OAuthWarningDialog({ warning, onCancel, onAccept }: { warning: OAuthWarning; onCancel: () => void; onAccept: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent nested size={warning.picture ? "lg" : "sm"} onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogMedia className="h-32 border-b-0 bg-transparent sm:h-36"><SignInNoticeBand warning={warning} className="absolute inset-0" /></DialogMedia>
        <SignInNoticePage warning={warning} onBack={onCancel} onContinue={onAccept} />
      </DialogContent>
    </Dialog>
  );
}

export { WarningPicture } from "./SignInNotice";
