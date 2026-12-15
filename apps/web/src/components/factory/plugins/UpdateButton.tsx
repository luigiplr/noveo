// Update: fetches the newest compatible version and moves to it, or opens the review when the
// new version asks for more than was granted (the installed one keeps running until then).
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { reviewUpdate } from "@/plugins/ui";
import { cn } from "@/ui/utils";

export function UpdateButton({ id, primary = false, className }: { id: string; primary?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const { runUpdate } = await import("@/plugins/updates");
      const r = await runUpdate(id);
      if (r === "needs-grant") reviewUpdate(id);
      else toast.success("Updated");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant={primary ? "default" : "outline"} size={primary ? "default" : "sm"} className={cn(!primary && "h-7 px-2.5 text-xs", className)} disabled={busy} onClick={() => void go()}>
      {busy && <Spinner />} Update
    </Button>
  );
}
