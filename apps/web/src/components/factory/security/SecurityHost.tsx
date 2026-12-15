// /security in the composer: runs the check here (no model turn) and shows what it found, with
// "Fix with the agent". Mounted once, beside the Publish button.
import { useEffect, useState } from "react";
import ShieldCheck from "lucide-react/icons/shield-check";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { registerSlashCommand } from "@/components/factory/chat/commands";
import { summary } from "@/security/report";
import { checkSecurity, useSecurity } from "@/security/store";
import { useFactory } from "@/ui/factory";
import { FindingList, FixButton, toFix } from "./Security";
import { Spinner } from "@/components/ui/spinner";

const OPEN = "noveo:security-check";

registerSlashCommand({
  id: "security",
  description: "Check the app for security problems",
  icon: ShieldCheck,
  run: () => { window.dispatchEvent(new Event(OPEN)); },
});

export function SecurityHost() {
  const [open, setOpen] = useState(false);
  const projectId = useFactory((s) => s.projectId) ?? "default";
  const linuxReady = useFactory((s) => s.linuxReady);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, []);
  useEffect(() => { if (open && linuxReady) void checkSecurity(projectId); }, [open, linuxReady, projectId]);
  const mine = useSecurity((s) => s.projectId === projectId);
  const status = useSecurity((s) => (mine ? s.status : "idle"));
  const report = useSecurity((s) => (mine ? s.report : null));
  const running = status === "running" || (open && !linuxReady) || status === "idle";
  const line = report && summary(report);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg">
        <DialogBody>
          <DialogHeader className="p-0 pr-6">
            <DialogTitle className="text-title">Security check</DialogTitle>
            <DialogDescription className="text-xs">
              {running ? (linuxReady ? "Checking the app…" : "Waiting for Linux…") : status === "error" ? "The security check didn't finish." : line ?? "No security issues found"}
            </DialogDescription>
          </DialogHeader>
          {running ? (
            <div className="flex h-24 items-center justify-center"><Spinner className="size-4 text-muted-foreground" /></div>
          ) : report && report.findings.length > 0 ? (
            <FindingList findings={report.findings} className="max-h-[min(55vh,26rem)]" />
          ) : null}
          {!running && report && report.skipped.length > 0 && (
            <p className="text-xs text-muted-foreground">Not checked: {report.skipped.join("; ")}.</p>
          )}
        </DialogBody>
        <DialogFooter className="flex-row justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          <Button variant="outline" disabled={running} onClick={() => void checkSecurity(projectId)}>Check again</Button>
          {report && report.findings.length > 0 && <FixButton findings={toFix(report.findings)} onSent={() => setOpen(false)} />}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
