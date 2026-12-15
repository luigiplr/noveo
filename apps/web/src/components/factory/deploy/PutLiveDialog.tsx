// "Put your test version live?": the one step between a test link and the live site. It says who
// sees what, what happens to the app's data (the live database's pending migrations, read first,
// src/deploy/data.ts), and stops harder, with a tick to confirm, when an update deletes data. Then
// the live site takes the tested deploy as it is (src/deploy promoteSite).
import { useEffect, useState } from "react";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { ago } from "@/deploy/publishPlan";
import { ENV_LABEL, liveOf } from "@/deploy/sites";
import { fixtureMode } from "@/deploy/state";
import type { DeployRecord, Site } from "@/deploy/types";
import { cn } from "@/ui/utils";
import { LaunchBand } from "./LaunchBand";

type Pending = { names: string[]; drops: string[] } | null;

export function PutLiveDialog({ open, onOpenChange, projectId, projectName, live, from }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  projectName: string;
  live: Site;
  from: { site: Site; rec: DeployRecord };
}) {
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const [sure, setSure] = useState(false);
  // Reset each time it opens, while rendering.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) { setWasOpen(open); if (open) { setPending(undefined); setSure(false); } }
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      const [data, guest] = await Promise.all([import("@/deploy/data"), fixtureMode() ? import("@/deploy/fixtures").then((m) => m.fixtureGuest) : import("@/deploy/guest").then((m) => m.linuxGuest)]);
      const files = await data.migrationFiles(projectId, guest);
      return data.pendingFor(projectId, live, files);
    })().then((p) => alive && setPending(p), () => alive && setPending(null));
    return () => { alive = false; };
  }, [open, projectId, live]);

  const host = (liveOf(live)?.url ?? live.name).replace(/^https:\/\//, "");
  const drops = pending?.drops ?? [];
  const updates = pending?.names.length ?? 0;
  const go = async () => {
    onOpenChange(false);
    const { promoteSite } = await import("@/deploy");
    void promoteSite(projectId, live.id, from.rec, { projectName, allowDrops: drops.length > 0 });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        {open && !drops.length && <LaunchBand provider={live.provider} mode="idle" className="h-28" />}
        <DialogBody className={cn("space-y-4", drops.length ? "pt-6" : "pt-3")}>
          <DialogHeader className="p-0">
            {drops.length > 0 && <span className="mb-2 grid size-9 place-items-center rounded-lg bg-destructive/10"><TriangleAlert className="size-4 text-destructive" /></span>}
            <DialogTitle className="text-heading">{drops.length ? "This update deletes data" : `Put your ${ENV_LABEL[from.site.env].toLowerCase()} version live?`}</DialogTitle>
            <DialogDescription className="text-ui leading-relaxed">
              Everyone visiting <span className="font-mono text-xs text-foreground">{host}</span> will see the version you tested {ago(from.rec.at)}.
            </DialogDescription>
          </DialogHeader>
          {pending === undefined ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="size-3" /> Checking what changes in your data</p>
          ) : drops.length ? (
            <div className="space-y-3">
              <p className="text-ui leading-relaxed text-muted-foreground">
                It removes things your live site has stored, and going back to an earlier version won't bring them back:
              </p>
              <ul className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 font-mono text-xs">
                {drops.map((d) => <li key={d} className="truncate">{d}</li>)}
              </ul>
              <label className="flex items-start gap-2.5 text-ui">
                <Checkbox checked={sure} onCheckedChange={(v) => setSure(v === true)} className="mt-0.5" />
                I understand this data will be deleted
              </label>
            </div>
          ) : (
            <ul className="space-y-1 rounded-lg border bg-surface px-3.5 py-2.5 text-ui">
              <li>Visitors get the tested version, as it is. Nothing is built again.</li>
              <li>{updates ? `Your data gets ${updates} update${updates === 1 ? "" : "s"} first.` : "Your data stays as it is."}</li>
            </ul>
          )}
          {!drops.length && <p className="text-xs text-muted-foreground">Changed your mind later? Go back to the earlier version from Sites.</p>}
        </DialogBody>
        <DialogFooter className="flex-row justify-end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Not yet</Button>
          {drops.length ? (
            <Button variant="destructive" disabled={!sure} onClick={() => void go()}>Delete and put live</Button>
          ) : (
            <Button disabled={pending === undefined} onClick={() => void go()}>Put it live</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
