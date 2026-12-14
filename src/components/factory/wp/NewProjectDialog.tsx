import { useEffect, useState } from "react";
// The project-type cards are whole-card radios with artwork, which shadcn has no part for: Radix directly.
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { Archive, Check, FolderInput, GitBranch, Globe, LayoutTemplate, Link2, Plug, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { newProject, useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { createWordPressProject } from "@/wp/actions";
import { openWpDialog, useWpDialog } from "@/wp/dialogs";
import { DEFAULT_PHP, PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";
import { slugOf } from "@/wp/starter";
import type { ProjectKind } from "@/projects";
import { pickFolder } from "../ImportFolderDialog";
import { ProjectMark } from "./ProjectMark";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";
import { createFrameworkProject } from "@/frameworkProject";
import { Spinner } from "@/components/ui/spinner";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";

type Start = { id: string; label: string; hint: string; icon: LucideIcon; cta: string };
const STARTER: Start[] = [{ id: "starter", label: "Starter app", hint: "A small page to build on", icon: Sparkles, cta: "Create" }];
const STARTS: Partial<Record<ProjectKind, Start[]>> = {
  next: [
    { id: "starter", label: "Starter app", hint: "A small app to build on", icon: Sparkles, cta: "Create" },
    { id: "github", label: "GitHub repo", hint: "One of yours or any public repo", icon: GitBranch, cta: "Choose repo" },
    { id: "folder", label: "Folder", hint: "A project from this computer", icon: FolderInput, cta: "Choose folder" },
  ],
  wordpress: [
    { id: "plugin", label: "New plugin", hint: "A plugin with a test site around it", icon: Plug, cta: "Create" },
    { id: "theme", label: "New theme", hint: "A block theme, active from the start", icon: LayoutTemplate, cta: "Create" },
    { id: "empty", label: "Empty site", hint: "A fresh install to try things on", icon: Globe, cta: "Create" },
    { id: "live", label: "Your live site", hint: "Pull a copy, push changes back", icon: Link2, cta: "Connect site" },
    { id: "backup", label: "Backup file", hint: "A .zip, .wpress or .sql file", icon: Archive, cta: "Choose backup" },
  ],
};

const TYPES: { kind: ProjectKind; label: string; hint: string }[] = [
  { kind: "next", label: "Next.js", hint: "Full-stack React" },
  { kind: "wordpress", label: "WordPress", hint: "Plugins, themes" },
  ...Object.values(FRAMEWORKS).map((f) => ({ kind: f.kind, label: f.label, hint: f.hint })),
];

/** New project: its name, its kind, and where it starts from. */
export function NewProjectDialog() {
  const d = useWpDialog();
  const open = d?.kind === "new";
  const count = useFactory((s) => s.projects.length);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ProjectKind>("next");
  const [start, setStart] = useState<Partial<Record<ProjectKind, string>>>({ next: "starter", wordpress: "plugin" });
  const [php, setPhp] = useState<PhpVersion>(DEFAULT_PHP);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) { setName(`Project ${count + 1}`); setError(null); setBusy(false); }
  }, [open]);

  const list = STARTS[kind] ?? STARTER;
  const current = list.find((s) => s.id === start[kind]) ?? list[0];
  const wp = kind === "wordpress";
  const showVersions = wp && (current.id === "plugin" || current.id === "theme" || current.id === "empty");
  const close = () => { if (!busy) openWpDialog(null); };

  async function go() {
    const title = name.trim() || `Project ${count + 1}`;
    setError(null);
    if (!wp) {
      if (current.id === "github") { openWpDialog(null); openSource({ kind: "import-github" }); return; }
      if (current.id === "folder") { openWpDialog(null); void pickFolder(); return; }
    } else {
      if (current.id === "backup") { openWpDialog({ kind: "restore", name: title, php }); return; }
      if (current.id === "live") { openWpDialog({ kind: "connect", name: title, php, newProject: true }); return; }
    }
    setBusy(true);
    try {
      if (wp) await createWordPressProject(title, current.id as "plugin" | "theme" | "empty", php);
      else if (isFrameworkKind(kind)) await createFrameworkProject(title, kind);
      else await newProject(title);
      openWpDialog(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
        </DialogHeader>
        <DialogBody className="gap-5">
          <Field>
            <FieldLabel htmlFor="np-name">Name</FieldLabel>
            <Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-9 text-ui" onKeyDown={(e) => { if (e.key === "Enter") void go(); }} />
          </Field>

          <RadioGroupPrimitive.Root value={kind} onValueChange={(v) => setKind(v as ProjectKind)} aria-label="Type" className="grid grid-cols-4 gap-2 max-sm:grid-cols-2" disabled={busy}>
            {TYPES.map((t) => (
              <RadioGroupPrimitive.Item
                key={t.kind}
                value={t.kind}
                className={cn(
                  "group relative flex min-h-[76px] flex-col gap-2 rounded-xl border bg-background p-3 text-left outline-none transition-[border-color,box-shadow] duration-150",
                  "hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/50",
                  "data-[state=checked]:border-foreground data-[state=checked]:shadow-[0_0_0_1px_var(--color-foreground)]",
                )}
              >
                <ProjectMark kind={t.kind} className="size-4" />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-ui font-medium">{t.label}</span>
                  <span className="truncate text-xs text-muted-foreground">{t.hint}</span>
                </span>
                <span className="absolute top-2.5 right-2.5 hidden size-4 place-items-center rounded-full bg-foreground text-background group-data-[state=checked]:grid">
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroupPrimitive.Root>

          {/* Both kinds' lists take the room of the longer one, so switching kind never moves the dialog. */}
          <div className="flex min-h-[322px] flex-col gap-1.5">
            <span id="np-start" className="text-ui font-medium">Start from</span>
            <RadioGroup
              value={current.id}
              onValueChange={(v) => setStart((s) => ({ ...s, [kind]: v }))}
              aria-labelledby="np-start"
              className="-mx-2 gap-0.5"
              disabled={busy}
            >
              {list.map((s) => (
                <Item key={s.id} asChild size="sm" className="min-h-12 cursor-pointer flex-nowrap gap-3 px-2 py-1.5 hover:bg-accent has-data-[state=checked]:bg-accent">
                  <label htmlFor={`np-${s.id}`}>
                    <ItemMedia variant="icon"><s.icon /></ItemMedia>
                    <ItemContent className="min-w-0 gap-0.5">
                      <ItemTitle>{s.label}</ItemTitle>
                      <ItemDescription className="truncate">{s.hint}</ItemDescription>
                    </ItemContent>
                    <RadioGroupItem value={s.id} id={`np-${s.id}`} />
                  </label>
                </Item>
              ))}
            </RadioGroup>
            {isFrameworkKind(kind) && (
              <p className="pt-2 text-xs text-muted-foreground">The first {FRAMEWORKS[kind].label} project installs its packages, which takes a minute or two.</p>
            )}
            {showVersions && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                {current.id === "plugin" || current.id === "theme" ? (
                  <code className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
                    {current.id === "plugin" ? "plugins" : "themes"}/{slugOf(name || "my-site")}
                  </code>
                ) : <span className="flex-1" />}
                <span className="text-xs text-muted-foreground">WordPress 7.1</span>
                <Select value={php} onValueChange={(v) => setPhp(v as PhpVersion)} disabled={busy}>
                  <SelectTrigger size="sm" className="h-7 w-auto gap-1 text-xs" aria-label="PHP version">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PHP_VERSIONS.map((v) => <SelectItem key={v} value={v} className="text-xs">PHP {v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter className="items-center">
          <span className="mr-auto text-xs text-muted-foreground max-[420px]:hidden">Projects stay in this browser</span>
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button disabled={busy} onClick={() => void go()}>
            {busy && <Spinner />} {current.cta}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
