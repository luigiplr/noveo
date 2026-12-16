// Settings → Agent: how the agent works. Its harness, the person's instructions for every project
// (each project's system prompt and AGENTS.md are in its own settings), its tools with a switch each, and web search. Skills and
// MCP servers are in Settings → Plugins. Saved as they change (src/agentConfig.ts); the next
// message starts a new agent with them.
import { useEffect, useState, useSyncExternalStore } from "react";
import FolderCog from "lucide-react/icons/folder-cog";
import Lock from "lucide-react/icons/lock";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { WebSearchSettings } from "./WebSearchSettings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { TOOL_GROUPS, agentConfig, loadAgentConfig, onAgentConfigChange, saveAgentConfig, toolOn } from "@/agentConfig";
import { cn } from "@/ui/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { HarnessSettings } from "./harness/HarnessSettings";
import { Saved, useAutosave } from "./Autosave";
import { CLIS_LIVE } from "@/harness/catalog";

function useConfig() {
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadAgentConfig().then(() => setReady(true)); }, []);
  return [useSyncExternalStore(onAgentConfigChange, agentConfig), ready] as const;
}

export function AgentSettings({ tab, onTab, onProjectSettings }: { tab: string; onTab: (t: string) => void; onProjectSettings?: () => void }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Agent" description="How it works for you. Changes apply from your next message." />
      <Tabs value={tab} onValueChange={onTab}>
        <TabsList variant="line" className="h-9 w-full justify-start gap-4 border-b px-0">
          {CLIS_LIVE && <TabsTrigger value="harness" className="flex-none px-0">Harness</TabsTrigger>}
          <TabsTrigger value="instructions" className="flex-none px-0">Instructions</TabsTrigger>
          <TabsTrigger value="tools" className="flex-none px-0">Tools</TabsTrigger>
          <TabsTrigger value="search" className="flex-none px-0">Web search</TabsTrigger>
        </TabsList>
        {CLIS_LIVE && <TabsContent value="harness" className="pt-3"><HarnessSettings /></TabsContent>}
        <TabsContent value="instructions" className="pt-3"><Instructions onProjectSettings={onProjectSettings} /></TabsContent>
        <TabsContent value="tools" className="pt-3"><Tools /></TabsContent>
        <TabsContent value="search" className="pt-3"><WebSearchSettings embedded /></TabsContent>
      </Tabs>
    </div>
  );
}

function Instructions({ onProjectSettings }: { onProjectSettings?: () => void }) {
  const [cfg, ready] = useConfig();
  const [extra, setExtra, extraSaved] = useAutosave(cfg.extra, (v) => saveAgentConfig({ extra: v }), ready);

  return (
    <div className="space-y-5">
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="agent-extra">For every project</FieldLabel>
          <Saved on={extraSaved} />
        </div>
        <Textarea
          id="agent-extra" value={extra} onChange={(e) => setExtra(e.target.value)} rows={5}
          placeholder={"Use TypeScript.\nKeep pages minimal, with lots of white space.\nAsk before adding a new page."}
          className="resize-y text-ui leading-relaxed"
        />
        <FieldDescription>Added to every chat, after the project's own prompt.</FieldDescription>
      </Field>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-surface/40 p-3">
        <FolderCog className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-muted-foreground">
          Each project has its own system prompt, made for its platform, and its own instructions. Change them in the project's settings.
        </p>
        {onProjectSettings && <Button variant="outline" size="sm" className="h-7 shrink-0 text-xs" onClick={onProjectSettings}>Project settings</Button>}
      </div>
    </div>
  );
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
