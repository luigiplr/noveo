// /check in the composer: diagnostics, the security check and the page audit at once
// (src/checks/store.ts), shown as one report grouped by kind, worst first. Each item's "Fix it"
// sends it to the chat, as the Security dialog does. Mounted once, beside SecurityHost: the
// slash menu is where /security already lives, and the app has no command palette.
import { useEffect, useState } from "react";
import Accessibility from "lucide-react/icons/accessibility";
import CodeXml from "lucide-react/icons/code-xml";
import ListChecks from "lucide-react/icons/list-checks";
import ShieldCheck from "lucide-react/icons/shield-check";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { SectionTitle } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { registerSlashCommand } from "@/components/factory/chat/commands";
import { countLine, fixItem, mergeChecks, type CheckItem, type CheckKind, type Group } from "@/checks/report";
import { checkEverything, useChecks } from "@/checks/store";
import { LEVEL_LABEL } from "@/security/report";
import type { Level } from "@/security/types";
import { getState, send, useFactory } from "@/ui/factory";

const OPEN = "noveo:check-everything";
/** Rows shown per group; the rest wait for a fix and another check. */
const SHOWN = 50;

registerSlashCommand({
  id: "check",
  description: "Check code, security and accessibility",
  icon: ListChecks,
  run: () => { window.dispatchEvent(new Event(OPEN)); },
});

const ICON: Record<CheckKind, typeof CodeXml> = { code: CodeXml, security: ShieldCheck, access: Accessibility };
const TONE: Record<Level, "error" | "warn" | "muted"> = { must: "error", should: "warn", note: "muted" };

export function CheckHost() {
  const [open, setOpen] = useState(false);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const linuxReady = useFactory((s) => s.linuxReady);
  const busy = useFactory((s) => s.busy);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);
  useEffect(() => { if (open && linuxReady) void checkEverything(projectId); }, [open, linuxReady, projectId]);
  const mine = useChecks((s) => s.projectId === projectId);
  const parts = useChecks((s) => s.parts);
  const running = useChecks((s) => s.running) || (open && !linuxReady);
  const report = mergeChecks(mine ? parts : {});
  const line = countLine(report.counts);
  const clear = !report.pending && !report.total && report.groups.every((g) => !g.error);

  async function fix(i: CheckItem) {
    if (getState().busy) return;
    const m = fixItem(i);
    const why = await send(m.text, [], m.files);
    if (why) toast.error(why);
    else setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg">
        <DialogBody>
          <DialogHeader className="p-0 pr-6">
            <DialogTitle className="text-title">Check everything</DialogTitle>
            <DialogDescription className="text-xs">
              {!linuxReady ? "Waiting for Linux…" : report.pending ? (line ? `${line} so far…` : "Checking the app…") : line ?? "Nothing to fix"}
            </DialogDescription>
          </DialogHeader>
          {clear ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><ListChecks /></EmptyMedia>
                <EmptyTitle>Nothing to fix</EmptyTitle>
                <EmptyDescription>The code, security and accessibility checks found no problems.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="max-h-[min(60vh,32rem)] space-y-5 overflow-y-auto overscroll-contain">
              {report.groups.map((g) => <GroupView key={g.kind} group={g} busy={busy} onFix={(i) => void fix(i)} />)}
            </div>
          )}
        </DialogBody>
        <DialogFooter className="flex-row justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          <Button variant="outline" disabled={running} onClick={() => void checkEverything(projectId)}>Check again</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupView({ group: g, busy, onFix }: { group: Group; busy: boolean; onFix: (i: CheckItem) => void }) {
  const Icon = ICON[g.kind];
  const more = g.items.length - SHOWN;
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <Icon className="size-3.5 text-muted-foreground" />
        <SectionTitle className="flex-1">{g.label}</SectionTitle>
        {g.pending ? <Spinner className="size-3 text-muted-foreground" /> : g.error ? <Badge variant="muted">Didn't run</Badge> : g.items.length ? (
          (["must", "should", "note"] as const).filter((l) => g.counts[l]).map((l) => (
            <Badge key={l} variant="outline" className="tabular-nums"><StatusDot tone={TONE[l]} /> {g.counts[l]} {l === "note" ? (g.counts[l] === 1 ? "note" : "notes") : LEVEL_LABEL[l].toLowerCase()}</Badge>
          ))
        ) : <Badge variant="ok">All clear</Badge>}
      </div>
      {g.pending ? (
        <div className="space-y-1.5"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
      ) : g.error ? (
        <p className="text-xs text-muted-foreground">{g.error}</p>
      ) : g.items.length > 0 && (
        <ItemGroup className="gap-1.5">
          {g.items.slice(0, SHOWN).map((i, n) => (
            <Item key={`${i.where}:${i.title}:${n}`} role="listitem" variant="outline" size="sm" className="flex-nowrap items-start gap-2.5 px-3 py-2.5">
              <ItemMedia className="pt-1.5"><StatusDot tone={TONE[i.level]} label={LEVEL_LABEL[i.level]} /></ItemMedia>
              <ItemContent className="min-w-0 gap-0.5">
                <ItemTitle className="w-full min-w-0 break-words">{i.title}</ItemTitle>
                {i.detail && <ItemDescription className="break-words">{i.detail}</ItemDescription>}
                {(i.where || i.source) && <p className="truncate font-mono text-2xs text-muted-foreground" title={i.where}>{[i.where, i.source].filter(Boolean).join(" · ")}</p>}
              </ItemContent>
              <ItemActions>
                <Button variant="outline" size="sm" className="h-7" disabled={busy} title={busy ? "The agent is working" : undefined} onClick={() => onFix(i)}>Fix it</Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
      {more > 0 && <p className="text-xs text-muted-foreground">{more} more. Fix these first, then check again.</p>}
      {g.skipped.length > 0 && <p className="text-xs text-muted-foreground">Not checked: {g.skipped.join("; ")}.</p>}
    </section>
  );
}
