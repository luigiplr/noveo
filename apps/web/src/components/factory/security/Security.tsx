// The security check in the Deploy dialog and the /security dialog: the findings list, the
// panel a must fix brings up before publishing, the quiet line otherwise, and "Fix with the
// agent", which sends the findings to the chat (src/security/report.ts fixMessage).
import { useEffect, useState } from "react";
import ChevronDown from "lucide-react/icons/chevron-down";
import ShieldAlert from "lucide-react/icons/shield-exclamation-point";
import ShieldCheck from "lucide-react/icons/shield-check";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fixMessage, LEVEL_LABEL, summary, where } from "@/security/report";
import { checkSecurity, mustFix, useSecurity } from "@/security/store";
import type { Finding, Level, Report } from "@/security/types";
import { getState, send, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";

const DOT: Record<Level, string> = { must: "bg-destructive", should: "bg-warn", note: "bg-muted-foreground/50" };

/** What a fix covers: must and should fix, or the notes when that's all there is. */
export const toFix = (findings: Finding[]) => {
  const real = findings.filter((f) => f.level !== "note");
  return real.length ? real : findings;
};

async function fixWithAgent(findings: Finding[]): Promise<boolean> {
  if (!findings.length || getState().busy) return false;
  const m = fixMessage(findings);
  const why = await send(m.text, [], m.files);
  if (why) { toast.error(why); return false; }
  return true;
}

export function FixButton({ findings, onSent, variant = "default" }: { findings: Finding[]; onSent?: () => void; variant?: "default" | "outline" }) {
  const busy = useFactory((s) => s.busy);
  return (
    <Button variant={variant} disabled={busy || !findings.length} title={busy ? "The agent is working" : undefined} onClick={() => void fixWithAgent(findings).then((ok) => ok && onSent?.())}>
      Fix with the agent
    </Button>
  );
}

export function FindingList({ findings, className }: { findings: Finding[]; className?: string }) {
  return (
    <ul className={cn("divide-y divide-border/60 overflow-y-auto overscroll-contain", className)}>
      {findings.map((f, i) => (
        <li key={`${f.file}:${f.line}:${i}`} className="flex gap-2.5 py-2.5 first:pt-0 last:pb-0">
          <span aria-hidden className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", DOT[f.level])} />
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-baseline gap-2">
              <p className="min-w-0 flex-1 text-ui leading-snug font-medium">{f.title}</p>
              <span className="shrink-0 text-2xs text-muted-foreground">{LEVEL_LABEL[f.level]}</span>
            </div>
            {where(f) && <p className="truncate font-mono text-2xs text-muted-foreground" title={where(f)}>{where(f)}</p>}
            <p className="text-xs leading-relaxed text-muted-foreground">{f.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Must fixes, before a publish: shown in place of the form, with the rest folded away. */
export function SecurityPanel({ report }: { report: Report }) {
  const must = mustFix(report);
  const rest = report.findings.filter((f) => f.level !== "must");
  const [more, setMore] = useState(false);
  return (
    <div className="space-y-3 rounded-lg border px-3.5 py-3">
      <p className="flex items-center gap-2 text-ui font-medium">
        <ShieldAlert className="size-4 shrink-0 text-destructive" />
        {must.length === 1 ? "1 problem to fix before publishing" : `${must.length} problems to fix before publishing`}
      </p>
      <FindingList findings={must} className="max-h-[min(40vh,18rem)]" />
      {rest.length > 0 && (
        <div>
          <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className={cn("size-3.5 transition-transform", !more && "-rotate-90")} />
            {rest.length} more to look at
          </button>
          {more && <FindingList findings={rest} className="mt-2 max-h-48" />}
        </div>
      )}
    </div>
  );
}

/** The last check in one quiet line; anything below a must fix opens on demand. */
export function SecurityLine({ projectId, onSent }: { projectId: string; onSent?: () => void }) {
  const mine = useSecurity((s) => s.projectId === projectId);
  const status = useSecurity((s) => s.status);
  const report = useSecurity((s) => s.report);
  const [open, setOpen] = useState(false);
  if (!mine || status === "idle" || status === "running") return null;
  if (status === "error" || !report) return <p className="text-xs text-muted-foreground">The security check didn't finish.</p>;
  const line = summary(report);
  if (!line) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-ok" /> No security issues found
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        <ShieldCheck className="size-3.5" />
        {line} from the security check
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && (
        <div className="space-y-2.5 rounded-lg border px-3.5 py-3">
          <FindingList findings={report.findings} className="max-h-56" />
          <div className="flex justify-end"><FixButton findings={toFix(report.findings)} variant="outline" onSent={onSent} /></div>
        </div>
      )}
    </div>
  );
}

/**
 * For the Deploy dialog: `pass()` runs the check and says whether publishing may go ahead
 * (no must fix, or the check couldn't run). `blocked` holds the panel up until "Deploy anyway".
 */
export function useSecurityGate(projectId: string, open: boolean) {
  const mine = useSecurity((s) => s.projectId === projectId);
  const status = useSecurity((s) => s.status);
  const report = useSecurity((s) => s.report);
  const waived = useSecurity((s) => s.waived);
  const held = mine && status === "done" && !waived && mustFix(report).length > 0;
  // Reopened on a held publish (after a fix, say): check again rather than show what was.
  useEffect(() => {
    if (open && held) void checkSecurity(projectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return {
    report: mine ? report : null,
    checking: mine && status === "running",
    blocked: held,
    pass: async () => mustFix(await checkSecurity(projectId)).length === 0,
  };
}
