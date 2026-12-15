// Settings › Plugins: everything that adds to Noveo, in one place. Installed: each plugin with a
// switch, its parts with a switch each (Pi-style filters, src/plugins/parts.ts), updates and
// Remove; what Noveo ships built in, from the same registries a plugin adds to; and where the
// gallery's listings come from. MCP servers: the person's own (ConnectionsSettings). Skills: every
// skill the agent can read, the person's own and the ones plugins bring (SkillsSettings).
import { useState, useSyncExternalStore } from "react";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Blocks from "lucide-react/icons/blocks";
import ChevronDown from "lucide-react/icons/chevron-down";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConnectionsSettings } from "../ConnectionsSettings";
import { SkillsSettings } from "../SkillsSettings";
import { PluginSettingsForm } from "./PluginSettingsForm";
import { PageHeader, SectionTitle } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { backends } from "@/backend/registry";
import { deployTargets } from "@/deploy/targets";
import { HOSTING_LIVE } from "@/account/session";
import { countOf, grantLines, KIND_LABEL, partName, partSummary, sourceLinks, titleOf } from "@/plugins/describe";
import featured from "@/plugins/featured.json";
import { HUB } from "@/plugins/hubIndex";
import { isCompatible, KEYWORD, PART_KINDS, type PartKind } from "@/plugins/manifest";
import { selectParts, togglePart } from "@/plugins/parts";
import type { InstalledPlugin } from "@/plugins/store";
import { openPlugins, reviewUpdate, useHub, useInstalled } from "@/plugins/ui";
import { newerListing } from "@/plugins/updates";
import { projectKinds } from "@/kinds";
import type { Registry } from "@/registry";
import { cn } from "@/ui/utils";
import { OutLinks, PluginMark } from "./common";
import { UpdateButton } from "./UpdateButton";

const withStore = async <T,>(fn: (s: Awaited<ReturnType<typeof import("@/plugins/store").pluginStore>>) => Promise<T>) => {
  const { pluginStore } = await import("@/plugins/store");
  return fn(await pluginStore());
};
const fail = (e: unknown) => toast.error((e as Error).message);
/** A package turned off or removed: its skills leave Settings › Skills now, not on the next turn. */
const forgetSkills = (e: InstalledPlugin) =>
  void import("@/mcp/skillHub").then((hub) => { for (const entry of e.parts.tools) hub.forgetSkills(`extension:${e.id}:${entry}`); });

export function PluginsSettings() {
  return (
    <div className="space-y-4">
      <PageHeader
        className="pr-8"
        title="Plugins"
        description="Plugins, your own MCP servers and your own skills."
        actions={<Button variant="outline" size="sm" className="h-8" onClick={() => openPlugins()}><Blocks /> Browse</Button>}
      />
      <Tabs defaultValue="installed">
        <TabsList variant="line" className="h-9 w-full justify-start gap-4 border-b px-0">
          <TabsTrigger value="installed" className="flex-none px-0">Installed</TabsTrigger>
          <TabsTrigger value="mcp" className="flex-none px-0">MCP servers</TabsTrigger>
          <TabsTrigger value="skills" className="flex-none px-0">Skills</TabsTrigger>
        </TabsList>
        <TabsContent value="installed" className="pt-3"><Installed /></TabsContent>
        <TabsContent value="mcp" className="pt-3"><ConnectionsSettings embedded /></TabsContent>
        <TabsContent value="skills" className="pt-3"><SkillsSettings embedded /></TabsContent>
      </Tabs>
    </div>
  );
}

/** The plugins installed in this browser, then the built-in ones and the catalogs. */
function Installed() {
  const installed = useInstalled();
  const { entries } = useHub();
  return (
    <div className="space-y-5">
      {!installed ? (
        <Skeleton className="h-14 rounded-lg" />
      ) : installed.length ? (
        <ul className="divide-y rounded-lg border">
          {installed.map((e) => <Row key={e.id} e={e} newer={newerListing(e, entries)?.version ?? null} />)}
        </ul>
      ) : (
        <Empty className="border">
          <EmptyDescription>Nothing installed yet.</EmptyDescription>
          <Button variant="outline" size="sm" onClick={() => openPlugins()}>Browse plugins</Button>
        </Empty>
      )}
      <BuiltIn />
      <Catalogs />
    </div>
  );
}

function Row({ e, newer }: { e: InstalledPlugin; newer: string | null }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const name = titleOf(e.manifest);
  const active = selectParts(e.parts, e.filter);
  const kinds = partSummary(e.parts);
  const runs = isCompatible(e.manifest);
  const summary = [kinds.map(([k]) => countOf(k, active[k].length)).join(", "), ...e.grant.net.slice(0, 2)].filter(Boolean).join(" · ");

  async function setPart(kind: PartKind, path: string, on: boolean) {
    await withStore((s) => s.setFilter(e.id, togglePart(e.parts, e.filter, kind, path, on))).catch(fail);
  }

  return (
    <li className={cn("transition-opacity", !e.enabled && "opacity-70")}>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <PluginMark name={e.name} className="size-8" />
        <button type="button" className="min-w-0 flex-1 text-left outline-none" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-ui font-medium">{name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{e.version}{e.pending ? ` → ${e.pending.version}` : newer ? ` → ${newer}` : ""}</span>
            {!e.enabled && <Badge variant="muted">Off</Badge>}
            {!runs && <Badge variant="warn">Needs a newer Noveo</Badge>}
            <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
          </span>
          <span className="block truncate text-xs text-muted-foreground">{e.pending ? "The update wants to do more" : summary || "Nothing to turn on"}</span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {e.pending ? <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => reviewUpdate(e.id)}>Review</Button>
            : newer ? <UpdateButton id={e.id} /> : null}
          <Switch checked={e.enabled} onCheckedChange={(on) => void withStore((s) => s.setEnabled(e.id, on)).then(() => { if (!on) forgetSkills(e); }, fail)} aria-label={`${name} on`} />
        </div>
      </div>
      {open && (
        <div className="space-y-4 border-t bg-surface/50 px-3 pt-3 pb-3.5 sm:pl-14">
          {PART_KINDS.filter((k) => e.parts[k].length).map((k) => (
            <div key={k} className="space-y-1">
              <p className="text-2xs font-medium text-muted-foreground">{KIND_LABEL[k].many}</p>
              <ul className="space-y-0.5">
                {e.parts[k].map((path) => {
                  const on = active[k].includes(path);
                  return (
                    <li key={path} className="flex min-h-8 items-center gap-3">
                      <span className="min-w-0 flex-1 truncate text-ui" title={path}>{partName(path)}</span>
                      <Switch checked={on} disabled={!e.enabled} onCheckedChange={(v) => void setPart(k, path, v)} aria-label={`${partName(path)} on`} />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <PluginSettingsForm e={e} />
          {grantLines(e.grant).length > 0 && (
            <div className="space-y-1">
              <p className="text-2xs font-medium text-muted-foreground">Allowed</p>
              <p className="text-xs text-muted-foreground">{grantLines(e.grant).map((l) => l.label).join(" · ")}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <OutLinks links={sourceLinks(e.source, e.manifest)} />
            <span className="flex-1" />
            {confirm ? (
              <span className="flex items-center gap-1">
                <span className="mr-1 text-xs">Remove {name}?</span>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setConfirm(false)}>Keep</Button>
                <Button variant="destructive" size="sm" className="h-7 px-2 text-xs" onClick={() => void withStore((s) => s.uninstall(e.id)).then(() => { forgetSkills(e); void import("@/plugins/settings").then((m) => m.forgetSettings(e.id)); toast.success(`Removed ${name}`); }, fail)}>Remove</Button>
              </span>
            ) : (
              <Button variant="quiet" size="inline" className="text-xs" onClick={() => setConfirm(true)}>Remove</Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function useRegistry<T extends { id: string; label: string }>(r: Registry<T>) {
  useSyncExternalStore(r.subscribe, r.version);
  return r.list().filter((x) => x.origin.kind === "builtin");
}

/** What ships with Noveo, made the same way an extension's contributions are. */
function BuiltIn() {
  const kinds = useRegistry(projectKinds);
  const targets = useRegistry(deployTargets).filter((t) => !t.own || HOSTING_LIVE);
  const bes = useRegistry(backends);
  const rows: Array<[string, string]> = [
    ...kinds.map((k) => [k.label, "Project type"] as [string, string]),
    ...targets.map((t) => [t.label, "Deploy target"] as [string, string]),
    ...bes.map((b) => [b.label, "Backend"] as [string, string]),
  ];
  return (
    <div className="space-y-2 border-t pt-5">
      <SectionTitle>Built in</SectionTitle>
      <ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        {rows.map(([label, what]) => (
          <li key={`${what}:${label}`} className="flex h-8 items-center justify-between gap-3 border-b border-border/60 text-ui">
            <span className="truncate">{label}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{what}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Catalogs() {
  const reviewed = (featured as { reviewed: string[] }).reviewed.length;
  return (
    <div className="space-y-2 border-t pt-5">
      <SectionTitle>Catalogs</SectionTitle>
      <ul className="divide-y rounded-lg border">
        <li className="flex items-center gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-ui font-medium">Noveo hub</p>
            <p className="truncate text-xs text-muted-foreground">npm and GitHub, tagged {KEYWORD}</p>
          </div>
          <a href="https://noveo.dev/plugins" target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 font-mono text-2xs text-muted-foreground hover:text-foreground">
            {new URL(HUB).host}<ArrowUpRight className="size-3" />
          </a>
        </li>
        <li className="flex items-center gap-3 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-ui font-medium">Reviewed by Noveo</p>
            <p className="truncate text-xs text-muted-foreground">Versions someone at Noveo has read</p>
          </div>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{reviewed}</span>
        </li>
      </ul>
    </div>
  );
}
