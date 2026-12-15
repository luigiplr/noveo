// The permission sheet: what a package will be able to do, checked before anything is kept.
// Opening it pins and fetches the package (prepareInstall: npm's integrity or the commit's tree)
// and shows exactly that version. Nothing installs until Install is pressed.
import { useState } from "react";
import ShieldCheck from "lucide-react/icons/shield-check";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { contributionLines, countOf, partName, partSummary, shortIntegrity, sourceLinks, titleOf } from "@/plugins/describe";
import type { Prepared } from "@/plugins/install";
import { formatSource } from "@/plugins/source";
import { usePromise } from "@/plugins/ui";
import { Facts, Heading, OutLinks, PluginMark, PermissionList } from "./common";

async function prepare(spec: string): Promise<Prepared> {
  const [{ prepareInstall }, { netFetch }] = await Promise.all([import("@/plugins/install"), import("@/net")]);
  return prepareInstall(spec, { fetch: netFetch });
}

export function InstallSheet({ spec, open, onOpenChange, onInstalled }: { spec: string; open: boolean; onOpenChange: (o: boolean) => void; onInstalled?: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const p = usePromise(() => (open ? prepare(spec) : Promise.resolve(null)), [spec, open, attempt]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = p.value;

  async function install() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const { confirmInstall } = await import("@/plugins/install");
      await confirmInstall(ready, ready.asks);
      toast.success(`Installed ${titleOf(ready.manifest)}`);
      onOpenChange(false);
      onInstalled?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const name = ready ? titleOf(ready.manifest) : spec.replace(/^(npm|git):(github\.com\/)?/, "");
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent size="md" nested>
        <DialogHeader className="flex-row items-center gap-3">
          <PluginMark name={name} />
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="truncate">Install {name}?</DialogTitle>
            <DialogDescription className="truncate font-mono text-2xs">{ready ? `${ready.name} ${ready.version}` : spec}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {p.loading ? (
            <div className="space-y-3" aria-busy>
              <p className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner /> Checking the plugin</p>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-3/5" />
            </div>
          ) : p.error ? (
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-ui"><TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn-text" />{p.error}</p>
              <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
            </div>
          ) : ready ? (
            <Details p={ready} />
          ) : null}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter className="items-center">
          {ready && <span className="mr-auto min-w-0 truncate text-2xs text-muted-foreground max-[420px]:hidden">{ready.manifest.license ?? "No licence"} · checked against {ready.source.kind === "npm" ? "npm" : "the commit"}</span>}
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!ready || !ready.compatible || busy} onClick={() => void install()}>
            {busy && <Spinner />} Install
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Details({ p }: { p: Prepared }) {
  const m = p.manifest;
  const adds = [...contributionLines(m.contributes), ...partSummary(p.parts).map(([k, n]) => countOf(k, n))];
  const runsCode = p.parts.tools.length > 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {p.reviewed ? <Badge variant="ok"><ShieldCheck /> Reviewed by Noveo</Badge> : <Badge variant="muted">Not reviewed by Noveo</Badge>}
        {!p.compatible && <Badge variant="warn">Needs a newer Noveo</Badge>}
      </div>
      {m.description && <p className="text-ui text-foreground/90">{m.description}</p>}

      <section className="space-y-2.5">
        <Heading>It can</Heading>
        <PermissionList permissions={p.asks.permissions} net={p.asks.net} />
        {runsCode && <p className="text-xs text-muted-foreground">It runs in its own sandbox. It can't see your other keys, other projects or this browser's storage.</p>}
      </section>

      {adds.length > 0 && (
        <section className="space-y-2">
          <Heading>What it adds</Heading>
          <ul className="space-y-1 text-ui">
            {adds.map((a) => <li key={a}>{a}</li>)}
          </ul>
          {p.parts.skills.length + p.parts.templates.length > 0 && (
            <p className="truncate text-xs text-muted-foreground">{[...p.parts.skills, ...p.parts.templates].map(partName).join(", ")}</p>
          )}
        </section>
      )}

      <section className="space-y-2.5 border-t pt-4">
        <Facts rows={[
          ["Version", p.version],
          ["Licence", m.license ?? "None stated"],
          // oxlint-disable-next-line react/jsx-key -- a [label, value] row, not a list
          ["Checked", <span className="font-mono">{shortIntegrity(p.integrity)}</span>],
        ]} />
        <OutLinks links={sourceLinks(formatSource(p.source), m)} />
      </section>
    </>
  );
}
