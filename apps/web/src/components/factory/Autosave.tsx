// A text field's autosave: it saves a moment after typing stops, and a small "Saved" says so.
// Settings › Agent and a project's system prompt (SystemPromptField.tsx) share it.
import { useEffect, useRef, useState } from "react";
import Check from "lucide-react/icons/check";
import { cn } from "@/ui/utils";

/** `value` is what's stored; the text follows it until the first load, then the person's typing. */
export function useAutosave(value: string, save: (v: string) => Promise<void>, ready: boolean) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(false);
  const first = useRef(true);
  useEffect(() => { if (ready && first.current) { first.current = false; setText(value); } }, [ready, value]);
  useEffect(() => {
    if (!ready || first.current || text === value) return;
    const t = setTimeout(() => void save(text).then(() => { setSaved(true); setTimeout(() => setSaved(false), 1400); }), 500);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return [text, setText, saved] as const;
}

export function Saved({ on }: { on: boolean }) {
  return <span className={cn("flex items-center gap-1 text-2xs text-muted-foreground transition-opacity", on ? "opacity-100" : "opacity-0")} aria-live="polite"><Check className="size-3" /> Saved</span>;
}
