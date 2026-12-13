import { useState } from "react";
import { Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cancelClear, resetProject, useFactory } from "@/ui/factory";

/** /clear asks before it resets the project: its files go back to the starter, kept first as a version. */
export function ClearProjectDialog() {
  const open = useFactory((s) => s.confirmClear);
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "this project");
  const busy = useFactory((s) => s.busy);
  const [working, setWorking] = useState(false);
  const reset = () => {
    setWorking(true);
    void resetProject().catch((e) => console.error("[factory] reset", e)).finally(() => setWorking(false));
  };
  return (
    <Dialog open={open || working} onOpenChange={(o) => { if (!o && !working) cancelClear(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <span className="grid size-10 place-items-center rounded-xl border border-destructive/30 bg-destructive/10 text-destructive"><TriangleAlert className="size-5" /></span>
          <DialogTitle className="text-[17px]">Reset {name}?</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            Its files go back to the starter app and the conversation starts over.{busy ? " The agent's turn stops." : ""}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          The files as they are now are kept as a version, <strong className="font-medium text-foreground">Before /clear</strong>, so you can bring them back. To start something new and keep this project as it is, use <strong className="font-medium text-foreground">/new</strong>.
        </p>
        <DialogFooter>
          <Button variant="ghost" disabled={working} onClick={cancelClear}>Cancel</Button>
          <Button variant="destructive" disabled={working} onClick={reset}>
            {working ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />} Reset project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
