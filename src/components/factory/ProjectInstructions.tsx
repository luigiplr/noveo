// "Project instructions": one text per project that every agent reads (src/projectInstructions.ts).
// The same field opens from the project menu (a dialog) and sits in Settings → Agent.
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useFactory } from "@/ui/factory";
import { loadInstructions, saveInstructions } from "@/projectInstructions";
import { cn } from "@/ui/utils";

const PLACEHOLDER = "How this project should look, sound and behave. The agent reads this every time.";

/** The open project's instructions, saved a moment after typing stops (and when the field goes). */
export function ProjectInstructionsField({ rows = 8, autoFocus = false, label = true, note }: { rows?: number; autoFocus?: boolean; label?: boolean; note?: string }) {
  const id = useFactory((s) => s.projectId) ?? "default";
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const last = useRef("");
  const pending = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    setText(null);
    void loadInstructions(id).then((t) => { if (live) { last.current = t; setText(t); } });
    return () => { live = false; };
  }, [id]);

  const save = (v: string) => {
    pending.current = null;
    if (v.trim() === last.current) return;
    last.current = v.trim();
    void saveInstructions(id, v).then(() => { setSaved(true); setTimeout(() => setSaved(false), 1400); });
  };
  useEffect(() => {
    if (text === null || text.trim() === last.current) return;
    pending.current = text;
    const t = setTimeout(() => save(text), 600);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closed before the pause: what was typed still saves.
  useEffect(() => () => { if (pending.current !== null) save(pending.current); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between">
          <Label htmlFor="project-instructions" className="text-[13px]">Project instructions</Label>
          <span className={cn("flex items-center gap-1 text-[11px] text-muted-foreground transition-opacity", saved ? "opacity-100" : "opacity-0")} aria-live="polite"><Check className="size-3" /> Saved</span>
        </div>
      )}
      <Textarea
        id="project-instructions"
        value={text ?? ""}
        disabled={text === null}
        onChange={(e) => setText(e.target.value)}
        rows={rows}
        autoFocus={autoFocus}
        placeholder={PLACEHOLDER}
        aria-label={label ? undefined : "Project instructions"}
        className="resize-y text-[13px] leading-relaxed"
      />
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export function ProjectInstructionsDialog({ open, onOpenChange, name }: { open: boolean; onOpenChange: (o: boolean) => void; name?: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Project instructions</DialogTitle>
          <DialogDescription>{name ? `For ${name} only. Saved as you type.` : "For this project only. Saved as you type."}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {open && <ProjectInstructionsField rows={10} autoFocus label={false} />}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
