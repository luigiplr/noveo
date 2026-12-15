import { useState } from "react";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cancelClear, resetProject, useFactory } from "@/ui/factory";
import { Spinner } from "@/components/ui/spinner";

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
      <DialogContent size="sm">
        <DialogHeader>
          <span className="mb-1 grid size-9 place-items-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive"><TriangleAlert className="size-4" /></span>
          <DialogTitle>Reset {name}?</DialogTitle>
          <DialogDescription>
            Its files go back to the starter app and the conversation starts over.{busy ? " The agent's turn stops." : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
        <p className="rounded-lg border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          The files as they are now are kept as a version, <strong className="font-medium text-foreground">Before /clear</strong>, so you can bring them back. To start something new and keep this project as it is, use <strong className="font-medium text-foreground">/new</strong>.
        </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={working} onClick={cancelClear}>Cancel</Button>
          <Button variant="destructive" disabled={working} onClick={reset}>
            {working ? <Spinner className="size-4" /> : <RotateCcw className="size-4" />} Reset project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
