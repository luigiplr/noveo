// Settings → Agent: how the agent works. Its instructions (the person's own, and the built-in
// prompt to read or rewrite), its tools and MCP servers with a switch each, and its skills
// (SkillsSettings). Saved as they change (src/agentConfig.ts); the next message starts a new agent with them.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, Lock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { WebSearchSettings } from "./WebSearchSettings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { TOOL_GROUPS, agentConfig, loadAgentConfig, onAgentConfigChange, saveAgentConfig, toolOn } from "@/agentConfig";
import { cn } from "@/ui/utils";
import { useFactory } from "@/ui/factory";
import { ConnectionsSettings } from "./ConnectionsSettings";
import { SkillsSettings } from "./SkillsSettings";
import { ProjectInstructionsField } from "./ProjectInstructions";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { HarnessSettings } from "./harness/HarnessSettings";

function useConfig() {
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadAgentConfig().then(() => setReady(true)); }, []);
  return [useSyncExternalStore(onAgentConfigChange, agentConfig), ready] as const;
}

export function AgentSettings({ tab, onTab }: { tab: string; onTab: (t: string) => void }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Agent" description="How it works for you. Changes apply from your next message." />
      <Tabs value={tab} onValueChange={onTab}>
        <TabsList variant="line" className="h-9 w-full justify-start gap-4 border-b px-0">
          <TabsTrigger value="harness" className="flex-none px-0">Harness</TabsTrigger>
          <TabsTrigger value="instructions" className="flex-none px-0">Instructions</TabsTrigger>
          <TabsTrigger value="tools" className="flex-none px-0">Tools</TabsTrigger>
          <TabsTrigger value="skills" className="flex-none px-0">Skills</TabsTrigger>
          <TabsTrigger value="mcp" className="flex-none px-0">MCP servers</TabsTrigger>
          <TabsTrigger value="search" className="flex-none px-0">Web search</TabsTrigger>
        </TabsList>
        <TabsContent value="harness" className="pt-3"><HarnessSettings /></TabsContent>
        <TabsContent value="instructions" className="pt-3"><Instructions /></TabsContent>
        <TabsContent value="tools" className="pt-3"><Tools /></TabsContent>
        <TabsContent value="skills" className="pt-3"><SkillsSettings embedded /></TabsContent>
        <TabsContent value="mcp" className="pt-3"><ConnectionsSettings embedded /></TabsContent>
        <TabsContent value="search" className="pt-3"><WebSearchSettings embedded /></TabsContent>
      </Tabs>
    </div>
  );
}

/** A text that saves itself a moment after typing stops, and says so. */
function useAutosave(value: string, save: (v: string) => Promise<void>, ready: boolean) {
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

function Instructions() {
  const [cfg, ready] = useConfig();
  const [builtIn, setBuiltIn] = useState("");
  // The built-in prompt for the open project's kind (src/agentPrompt.ts).
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  useEffect(() => { void import("@/agent").then((m) => setBuiltIn(m.basePrompt(true, kind))); }, [kind]);
  const [extra, setExtra, extraSaved] = useAutosave(cfg.extra, (v) => saveAgentConfig({ extra: v }), ready);
  const [open, setOpen] = useState(false);
  const [base, setBase, baseSaved] = useAutosave(cfg.base || builtIn, (v) => saveAgentConfig({ base: v.trim() === builtIn.trim() ? "" : v }), ready && !!builtIn);
  const edited = !!cfg.base.trim();

  return (
    <div className="space-y-6">
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="agent-extra">Your instructions</FieldLabel>
          <Saved on={extraSaved} />
        </div>
        <Textarea
          id="agent-extra" value={extra} onChange={(e) => setExtra(e.target.value)} rows={5}
          placeholder={"Use TypeScript.\nKeep pages minimal, with lots of white space.\nAsk before adding a new page."}
          className="resize-y text-ui leading-relaxed"
        />
        <FieldDescription>Added to every chat.</FieldDescription>
      </Field>

      <ProjectInstructionsField rows={4} note="For this project only." />

      <Field>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FieldLabel htmlFor="agent-base">Built-in prompt</FieldLabel>
            <span className={cn("rounded-full px-2 py-0.5 text-2xs font-medium", edited ? "bg-agent/10 text-agent" : "bg-muted text-muted-foreground")}>{edited ? "Edited" : "Default"}</span>
          </div>
          <div className="flex items-center gap-2">
            <Saved on={baseSaved} />
            {edited && (
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={() => { setBase(builtIn); void saveAgentConfig({ base: "" }); }}>
                <RotateCcw className="size-3" /> Reset
              </Button>
            )}
          </div>
        </div>
        {/* Folded to its first lines: few want to read it all, and fewer to edit it. */}
        {open ? (
          <Textarea
            id="agent-base" value={base} onChange={(e) => setBase(e.target.value)} rows={16} disabled={!builtIn} spellCheck={false} autoFocus
            className="resize-y font-mono text-2xs leading-relaxed"
          />
        ) : (
          <button
            type="button" onClick={() => setOpen(true)} disabled={!builtIn}
            className="group relative block w-full overflow-hidden rounded-md border bg-surface/40 px-3 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span className="line-clamp-4 font-mono text-2xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{base}</span>
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background to-transparent" />
          </button>
        )}
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">What the agent is told before anything else. Edit with care.</p>
          <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={() => setOpen((o) => !o)} disabled={!builtIn}>
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} /> {open ? "Collapse" : "Show and edit"}
          </Button>
        </div>
      </Field>
    </div>
  );
}

function Saved({ on }: { on: boolean }) {
  return <span className={cn("flex items-center gap-1 text-2xs text-muted-foreground transition-opacity", on ? "opacity-100" : "opacity-0")} aria-live="polite"><Check className="size-3" /> Saved</span>;
}

function Tools() {
  const [cfg] = useConfig();
  const all = TOOL_GROUPS.flatMap((g) => g.tools);
  const count = all.filter((t) => toolOn(cfg, t.name)).length;
  const set = (names: string[], on: boolean) => {
    const off = new Set(cfg.off);
    names.forEach((n) => (on ? off.delete(n) : off.add(n)));
    void saveAgentConfig({ off: [...off] });
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{count} of {all.length} on. Turn off what you don't want it to use.</p>
      {TOOL_GROUPS.map((g) => {
        const free = g.tools.filter((t) => !t.locked);
        const onCount = g.tools.filter((t) => toolOn(cfg, t.name)).length;
        const groupOn = onCount > 0;
        return (
          <section key={g.id} className={cn("rounded-lg border transition-opacity", !groupOn && "opacity-70")}>
            <div className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-ui font-medium">{g.label}</p>
                  {g.mcp && <Badge variant="outline" className="font-mono text-muted-foreground">MCP · {g.mcp}</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">{g.note}</p>
              </div>
              {free.length ? (
                <Switch checked={groupOn} onCheckedChange={(on) => set(free.map((t) => t.name), on)} aria-label={`${g.label} on`} />
              ) : (
                <span className="flex items-center gap-1 text-2xs text-muted-foreground"><Lock className="size-3" /> Always on</span>
              )}
            </div>
            {g.tools.length > 1 && (
              <ul className="grid grid-cols-1 gap-x-4 border-t px-3 py-1.5 sm:grid-cols-2">
                {g.tools.map((t) => (
                  <li key={t.name} className="flex min-w-0 items-center gap-2 py-1">
                    <span className="min-w-0 flex-1 truncate text-xs" title={t.name}>{t.label}</span>
                    <code className="hidden truncate font-mono text-2xs text-muted-foreground md:inline">{t.name}</code>
                    {t.locked ? <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="Always on" /> : (
                      <Switch className="scale-75" checked={toolOn(cfg, t.name)} onCheckedChange={(on) => set([t.name], on)} aria-label={`${t.label} on`} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
