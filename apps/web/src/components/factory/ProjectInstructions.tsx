// "Project instructions": one text per project that every agent reads (src/projectInstructions.ts).
// Edited inside the project's details in All projects (ProjectSettings.tsx).
import { useEffect, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useFactory } from "@/ui/factory";
import { loadInstructions, saveInstructions } from "@/projectInstructions";
import { cn } from "@/ui/utils";

const PLACEHOLDER = "How this project should look, sound and behave. The agent reads this every time.";

/** The open project's instructions, saved a moment after typing stops (and when the field goes). */
export function ProjectInstructionsField({ rows = 8, autoFocus = false, label = true, note, projectId }: { rows?: number; autoFocus?: boolean; label?: boolean; note?: string; projectId?: string }) {
  const openId = useFactory((s) => s.projectId);
  const id = projectId ?? openId ?? "default";
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const last = useRef("");
  const pending = useRef<string | null>(null);

  // Another project: nothing to show until its text loads.
  const [shown, setShown] = useState(id);
  if (shown !== id) {
    setShown(id);
    setText(null);
  }
  useEffect(() => {
    let live = true;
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
    <Field>
      {label && (
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="project-instructions">Project instructions</FieldLabel>
          <span className={cn("flex items-center gap-1 text-2xs text-muted-foreground transition-opacity", saved ? "opacity-100" : "opacity-0")} aria-live="polite"><Check className="size-3" /> Saved</span>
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
        className="resize-y text-ui leading-relaxed"
      />
      {note && <FieldDescription>{note}</FieldDescription>}
    </Field>
  );
}

