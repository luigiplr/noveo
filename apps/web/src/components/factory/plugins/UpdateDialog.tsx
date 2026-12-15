// An update that asks for more than was granted: what's new, what it keeps, and the choice.
// Until Update is pressed the installed version keeps running (src/plugins/store.ts pending).
import { useState } from "react";
import Check from "lucide-react/icons/check";
import Plus from "lucide-react/icons/plus";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { grantLines, sourceLinks, titleOf } from "@/plugins/describe";
import { requested, widened } from "@/plugins/manifest";
import { reviewUpdate, useInstalled, usePluginsDialog } from "@/plugins/ui";
import { Heading, OutLinks, PluginMark } from "./common";

export function UpdateDialog() {
  const { review } = usePluginsDialog();
  const installed = useInstalled();
  const e = review ? installed?.find((x) => x.id === review) : undefined;
  const p = e?.pending;
  const [busy, setBusy] = useState<"keep" | "update" | null>(null);

  if (!e || !p) return null;
  const asks = requested(p.manifest);
  const fresh = grantLines(p.asks);
  // What the new version still asks for that was already allowed.
  const kept = grantLines({
    permissions: asks.permissions.filter((x) => e.grant.permissions.includes(x)),
    net: asks.net.filter((h) => !widened(e.grant, { permissions: [], net: [h] }).net.length),
  }).filter((l) => !fresh.some((f) => f.key === l.key));
  const name = titleOf(e.manifest);

  async function act(kind: "keep" | "update") {
    setBusy(kind);
    try {
      const { pluginStore } = await import("@/plugins/store");
      const store = await pluginStore();
      if (kind === "keep") await store.decline(e!.id);
      else { await store.approve(e!.id, asks); toast.success(`${name} is on ${p!.version}`); }
      reviewUpdate(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) reviewUpdate(null); }}>
      <DialogContent size="sm" nested>
        <DialogHeader className="flex-row items-center gap-3">
          <PluginMark name={e.name} />
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="truncate">Update {name}?</DialogTitle>
            <DialogDescription>
              {e.version} → {p.version} asks for {fresh.length === 1 ? "one thing" : `${fresh.length} things`} it couldn't do before.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <ul className="space-y-2">
            {fresh.map((l) => (
              <li key={l.key} className="flex items-center gap-2.5 text-ui">
                <Plus className="size-3.5 shrink-0 text-warn-text" />
                <span className="min-w-0 flex-1 truncate">{l.label}</span>
                <Badge variant="warn">New</Badge>
              </li>
            ))}
            {kept.map((l) => (
              <li key={l.key} className="flex items-center gap-2.5 text-ui text-muted-foreground">
                <Check className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{l.label}</span>
                <span className="text-2xs">Kept</span>
              </li>
            ))}
          </ul>
          {p.manifest.description && (
            <section className="space-y-1.5">
              <Heading>About {p.version}</Heading>
              <p className="text-xs text-muted-foreground">{p.manifest.description}</p>
            </section>
          )}
          <p className="text-xs text-muted-foreground">Until you choose, {e.version} keeps working.</p>
          <OutLinks links={sourceLinks(p.source, p.manifest)} />
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={!!busy} onClick={() => void act("keep")}>{busy === "keep" && <Spinner />} Keep {e.version}</Button>
          <Button disabled={!!busy} onClick={() => void act("update")}>{busy === "update" && <Spinner />} Update</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
