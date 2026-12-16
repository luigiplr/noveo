// A project's system prompt, in its settings (ProjectSettings.tsx): the built-in one for its
// platform (src/agentPrompt.ts), folded to its first lines, or the person's rewrite of it for
// this project only (src/agentConfig.ts `bases`).
import { useEffect, useState, useSyncExternalStore } from "react";
import ChevronDown from "lucide-react/icons/chevron-down";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { agentConfig, baseFor, loadAgentConfig, onAgentConfigChange, saveBase } from "@/agentConfig";
import { cn } from "@/ui/utils";
import { Saved, useAutosave } from "./Autosave";

export function SystemPromptField({ projectId, kind }: { projectId: string; kind?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadAgentConfig().then(() => setReady(true)); }, []);
  const cfg = useSyncExternalStore(onAgentConfigChange, agentConfig);
  const [builtIn, setBuiltIn] = useState("");
  useEffect(() => { void import("@/agent").then((m) => setBuiltIn(m.basePrompt(true, kind))); }, [kind]);
  const mine = baseFor(cfg, projectId);
  const [open, setOpen] = useState(false);
  const [text, setText, saved] = useAutosave(mine || builtIn, (v) => saveBase(projectId, v.trim() === builtIn.trim() ? "" : v), ready && !!builtIn);
  const edited = !!mine;

  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FieldLabel htmlFor="project-system-prompt">System prompt</FieldLabel>
          <span className={cn("rounded-full px-2 py-0.5 text-2xs font-medium", edited ? "bg-agent/10 text-agent" : "bg-muted text-muted-foreground")}>{edited ? "Edited" : "Default"}</span>
        </div>
        <div className="flex items-center gap-2">
          <Saved on={saved} />
          {edited && (
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => { setText(builtIn); void saveBase(projectId, ""); }}>
              <RotateCcw className="size-3" /> Reset
            </Button>
          )}
        </div>
      </div>
      {/* Folded to its first lines: few want to read it all, and fewer to edit it. */}
      {open ? (
        <Textarea
          id="project-system-prompt" value={text} onChange={(e) => setText(e.target.value)} rows={16} disabled={!builtIn} spellCheck={false} autoFocus
          className="resize-y font-mono text-2xs leading-relaxed"
        />
      ) : (
        <button
          type="button" onClick={() => setOpen(true)} disabled={!builtIn}
          className="group relative block w-full overflow-hidden rounded-md border bg-surface/40 px-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="line-clamp-4 font-mono text-2xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{text}</span>
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background to-transparent" />
        </button>
      )}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">What the agent is told first, made for this project's platform. Edit with care.</p>
        <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={() => setOpen((o) => !o)} disabled={!builtIn}>
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} /> {open ? "Collapse" : "Show and edit"}
        </Button>
      </div>
    </Field>
  );
}
