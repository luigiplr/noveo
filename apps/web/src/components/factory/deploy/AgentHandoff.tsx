// "Use your agent" in Publish: the project as a .zip in Downloads and a prompt on the clipboard
// for the visitor's own coding agent (src/deploy/handoff.ts). Nothing leaves this browser.
import { useState } from "react";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Download from "lucide-react/icons/download";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { download } from "@/deploy/archive";
import { handoffZip } from "@/deploy/handoff";
import { handoffPrompt, type Handoff } from "@/deploy/handoffPrompt";

export function AgentHandoff({ handoff, ready, onBack }: { handoff: Handoff; ready: boolean; onBack: () => void }) {
  const prompt = handoffPrompt(handoff);
  const [state, setState] = useState<"idle" | "packing" | "done">("idle");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard?.writeText(prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  const go = async () => {
    setState("packing");
    try {
      // The prompt first, while the click still counts as the person's: packing can take a while.
      await copy().catch(() => {});
      const noop = () => {};
      const bytes = await handoffZip(handoff, { log: noop, progress: noop, signal: new AbortController().signal });
      download(bytes, handoff.file, "application/zip");
      setState("done");
    } catch (e) {
      toast.error((e as Error).message);
      setState("idle");
    }
  };

  return (
    <>
      <DialogBody className="pt-5">
        <DialogHeader className="gap-1 p-0 pr-6">
          <DialogTitle className="text-title">Use your agent</DialogTitle>
          <DialogDescription className="text-xs">Saves {handoff.file} to your Downloads and copies a prompt for Claude Code, Codex or any coding agent.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Textarea aria-label="Prompt" readOnly value={prompt} rows={11} className="resize-none font-mono text-2xs leading-relaxed" />
          <Button size="icon-xs" variant="ghost" aria-label="Copy prompt" className="absolute top-1.5 right-1.5 text-muted-foreground" onClick={() => void copy()}>
            {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
          </Button>
        </div>
        {state === "done" && <p className="text-xs text-muted-foreground">Saved {handoff.file}. The prompt is on your clipboard.</p>}
      </DialogBody>
      <DialogFooter className="flex-row justify-end">
        <Button variant="ghost" onClick={onBack}>Back</Button>
        <Button onClick={() => void go()} disabled={!ready || state === "packing"}>
          {state === "packing" ? <Spinner /> : <Download className="size-3.5" />}
          {!ready ? "Starting Linux…" : state === "done" ? "Download again" : "Download and copy"}
        </Button>
      </DialogFooter>
    </>
  );
}
