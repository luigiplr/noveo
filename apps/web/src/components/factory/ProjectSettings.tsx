// One project's settings inside All projects: its details, where it's published (Sites), its
// backend, instructions, agent memories and Linux memory. Everything works for a listed project without making it the open project first.
import { useEffect, useState, type ReactNode } from "react";
import ExternalLink from "lucide-react/icons/external-link";
import RotateCw from "lucide-react/icons/rotate-cw";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currentLink } from "@/backend/connect";
import { PROVIDER_LABEL, type BackendLink } from "@/backend/format";
import { kindOf } from "@/kinds";
import { useBootedConfig, useLinuxConfig } from "@/linuxConfig";
import { setProjectMemory } from "@/projectMemory";
import { ago } from "@/ui/checkpointList";
import { ProjectInstructionsField } from "./ProjectInstructions";
import { ProjectBackend } from "./ProjectBackend";
import { SitesOverview, SitesSettings } from "./SitesSettings";
import { ProjectMemories } from "./MemorySettings";
import { gb, MemorySlider } from "./MemorySlider";
import { kindId, ProjectCover, type ProjectMeta } from "./ProjectTiles";

export function ProjectSettings({ project, current, busy, onOpen, tab, onTab }: { project: ProjectMeta; current: boolean; busy: boolean; onOpen: () => void; tab: string; onTab: (tab: string) => void }) {
  return (
    <Tabs value={tab} onValueChange={onTab}>
      <TabsList variant="line" className="h-9 w-full justify-start gap-5 border-b px-0">
        <TabsTrigger value="overview" className="flex-none px-0">Overview</TabsTrigger>
        <TabsTrigger value="sites" className="flex-none px-0">Sites</TabsTrigger>
        <TabsTrigger value="backend" className="flex-none px-0">Backend</TabsTrigger>
        <TabsTrigger value="instructions" className="flex-none px-0">Instructions</TabsTrigger>
        <TabsTrigger value="memory" className="flex-none px-0">Memory</TabsTrigger>
        <TabsTrigger value="linux" className="flex-none px-0">Linux</TabsTrigger>
      </TabsList>
      <TabsContent value="overview" className="pt-5"><Overview project={project} current={current} busy={busy} onOpen={onOpen} /></TabsContent>
      <TabsContent value="sites" className="pt-5"><SitesSettings projectId={project.id} projectName={project.name} current={current} /></TabsContent>
      <TabsContent value="backend" className="pt-5"><ProjectBackend projectId={project.id} current={current} /></TabsContent>
      <TabsContent value="instructions" className="pt-5">
        <div className="space-y-5">
          <PageHeader title="Instructions" description="How the agent should work in this project." />
          <ProjectInstructionsField projectId={project.id} rows={12} label={false} note="Saved in this project's AGENTS.md. The agent reads it every time." />
        </div>
      </TabsContent>
      <TabsContent value="memory" className="pt-5"><ProjectMemories projectId={project.id} /></TabsContent>
      <TabsContent value="linux" className="pt-5"><ProjectLinux project={project} current={current} /></TabsContent>
    </Tabs>
  );
}

function Overview({ project, current, busy, onOpen }: { project: ProjectMeta; current: boolean; busy: boolean; onOpen: () => void }) {
  const [backend, setBackend] = useState<BackendLink | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void currentLink(project.id).then((link) => { if (live) setBackend(link); });
    return () => { live = false; };
  }, [project.id]);
  const kind = kindOf(kindId(project));
  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div>
        <ProjectCover p={project} className="aspect-[4/3] w-full rounded-xl" animated />
        <Button className="mt-3 w-full" disabled={busy && !current} onClick={onOpen}>
          {current ? "Back to project" : project.elsewhere ? "Bring it here" : "Open project"}
        </Button>
        {project.elsewhere && <p className="mt-2 text-center text-2xs text-muted-foreground">It's open in another tab.</p>}
      </div>
      <dl className="min-w-0">
        <Detail label="Stack">{kind.label}</Detail>
        <Detail label="Folder">{project.folder ?? "Projects"}</Detail>
        <Detail label="Created">{new Date(project.createdAt).toLocaleDateString()}</Detail>
        <Detail label="Last edited">{project.updatedAt ? ago(project.updatedAt) : "Not edited yet"}</Detail>
        <Detail label="Linux memory">{project.memoryMiB ? gb(project.memoryMiB) : "Default"}</Detail>
        <Detail label="Sites"><SitesOverview projectId={project.id} /></Detail>
        <Detail label="Backend">
          {backend === undefined ? "Loading…" : backend ? <>{PROVIDER_LABEL[backend.provider]} · {backend.name}</> : "None"}
        </Detail>
        {project.wp?.site && (
          <Detail label="Live site">
            <a href={project.wp.site} target="_blank" rel="noopener" className="inline-flex min-w-0 items-center gap-1 truncate underline underline-offset-2">
              <span className="truncate">{new URL(project.wp.site).hostname}</span><ExternalLink className="size-3 shrink-0" />
            </a>
          </Detail>
        )}
        <div className="pt-4 text-xs leading-relaxed text-muted-foreground">
          Files, chats, versions, instructions and memories stay in this browser.
        </div>
      </dl>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-b py-3 text-ui first:pt-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 wrap-break-word">{children}</dd>
    </div>
  );
}

function ProjectLinux({ project, current }: { project: ProjectMeta; current: boolean }) {
  const defaults = useLinuxConfig();
  const booted = useBootedConfig();
  const [restarting, setRestarting] = useState(false);
  const value = project.memoryMiB ?? defaults.memoryMiB;
  const pending = current && !!booted && booted.memoryMiB !== value;

  async function restart() {
    setRestarting(true);
    try { await (await import("@/linux")).restartLinux(); } finally { setRestarting(false); }
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Linux memory" description="Room for this project's installs and builds. Applies the next time Linux starts." />
      {pending && (
        <div className="flex items-center gap-3 rounded-lg border border-warn/40 bg-warn/10 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-ui font-medium">Restart to apply</p>
            <p className="text-xs text-muted-foreground">Your project is saved first, then the page reloads.</p>
          </div>
          <Button variant="outline" size="sm" disabled={restarting} onClick={() => void restart()}>{restarting ? <Spinner /> : <RotateCw />} Restart</Button>
        </div>
      )}
      <Field>
        <div className="flex items-center justify-between gap-3">
          <FieldLabel htmlFor="project-linux-memory">Memory</FieldLabel>
          <span className="text-ui font-medium tabular-nums">{gb(value)}</span>
        </div>
        <MemorySlider id="project-linux-memory" label="Memory for this project" value={value} risky={(mib) => mib < 2048} onChange={(mib) => void setProjectMemory(project.id, mib)} />
        <FieldDescription>{project.memoryMiB ? `This project always gets ${gb(value)}.` : `Uses the browser default, ${gb(defaults.memoryMiB)}.`}</FieldDescription>
      </Field>
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" disabled={!project.memoryMiB} onClick={() => void setProjectMemory(project.id, undefined)}>Use default</Button>
      </div>
      {!current && <p className="text-xs text-muted-foreground">Open the project to start Linux with this setting.</p>}
      {current && !pending && <p className="flex items-center gap-1 text-xs text-muted-foreground">Changes take effect after a restart. <RotateCw className="size-3" /></p>}
    </div>
  );
}
