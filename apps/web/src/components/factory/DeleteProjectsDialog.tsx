// All projects' bulk delete: one confirm for the whole selection, naming each project.
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { deleteProjects, type getState } from "@/ui/factory";

type ProjectMeta = ReturnType<typeof getState>["projects"][number];

export function DeleteProjectsDialog({ projects, open, onOpenChange, onDeleted }: {
  projects: ProjectMeta[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const [working, setWorking] = useState(false);
  const n = projects.length;
  const linked = projects.some((p) => p.wp?.site);
  const go = () => {
    setWorking(true);
    deleteProjects(projects.map((p) => p.id)).then(
      () => { toast(n === 1 ? `Deleted ${projects[0]!.name}` : `Deleted ${n} projects`); onDeleted(); onOpenChange(false); },
      (e: unknown) => { console.error("[factory] delete projects", e); toast("Some projects couldn't be deleted"); },
    ).finally(() => setWorking(false));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!working) onOpenChange(o); }}>
      <DialogContent size="sm" nested showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{n === 1 ? `Delete ${projects[0]?.name}?` : `Delete ${n} projects?`}</DialogTitle>
          <DialogDescription>
            Their files, chats and versions go too. This can't be undone.
            {linked && " Linked WordPress sites keep their live copy."}
          </DialogDescription>
        </DialogHeader>
        {n > 1 && (
          <DialogBody>
            <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-ui text-muted-foreground">
              {projects.map((p) => <li key={p.id} className="truncate">{p.name}</li>)}
            </ul>
          </DialogBody>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={working}>Keep</Button>
          <Button variant="destructive" onClick={go} disabled={working || !n}>
            {working && <Spinner />}
            {n === 1 ? "Delete" : `Delete ${n}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
