import { useEffect, useRef, useState } from "react";
// The project-type cards are whole-card radios with artwork, which shadcn has no part for: Radix directly.
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { Archive, FolderInput, GitBranch, Globe, LayoutGrid, LayoutTemplate, Link2, Plug, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { newProject, useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { createWordPressProject } from "@/wp/actions";
import { openWpDialog, useWpDialog } from "@/wp/dialogs";
import { DEFAULT_PHP, PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";
import { slugOf } from "@/wp/starter";
import type { ProjectKind } from "@/projects";
import { projectKinds, type ProjectStart } from "@/kinds";
import { pickFolder } from "../ImportFolderDialog";
import { markOf, ProjectMark } from "./ProjectMark";
import type { StackScene } from "../stackScene";
import { useTheme } from "@/ui/theme";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";
import { createFrameworkProject } from "@/frameworkProject";
import { Spinner } from "@/components/ui/spinner";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Item } from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { TemplateStart, type TemplatePick } from "../packages/TemplateStart";
import { extensionStart } from "@/ext/contributions";

// The kinds and their starts come from the registry (src/kinds.ts); the icons are the dialog's.
type Start = ProjectStart & { icon: LucideIcon };
const ICONS: Record<string, LucideIcon> = { starter: Sparkles, github: GitBranch, folder: FolderInput, plugin: Plug, theme: LayoutTemplate, empty: Globe, live: Link2, backup: Archive };
const STARTER: Start[] = [{ id: "starter", label: "Starter app", hint: "A small page to build on", icon: Sparkles, cta: "Create" }];
const startsOf = (kind: ProjectKind): Start[] | undefined => projectKinds.get(kind)?.starts.map((s) => ({ ...s, icon: ICONS[s.id] ?? Sparkles }));
const typesOf = () => projectKinds.list().map((k) => ({ kind: k.id as ProjectKind, label: k.label, hint: k.hint, ext: k.origin.kind === "extension" }));
/** Next.js apps can also start from a package's template (TemplateStart). */
const TEMPLATE: Start = { id: "template", label: "Template", hint: "Ready-made apps from packages", icon: LayoutGrid, cta: "Create" };
const withTemplate = (kind: ProjectKind, list: Start[]) => (kind === "next" ? [list[0], TEMPLATE, ...list.slice(1)] : list);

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
  const [template, setTemplate] = useState<TemplatePick | null>(null);
  const linked = open ? d.template : undefined;

  useEffect(() => {
    if (open) { setName(`Project ${count + 1}`); setError(null); setBusy(false); setTemplate(null); }
    // /app?template=<slug>: a Next.js app, starting from that template.
    if (linked) { setKind("next"); setStart((s) => ({ ...s, next: "template" })); }
  }, [open]);

  const list = withTemplate(kind, startsOf(kind) ?? STARTER);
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
    if (current.id === "template" && !template) { setError("Pick a template."); return; }
    const fromExt = extensionStart(kind, current.id);
    setBusy(true);
    try {
      if (current.id === "template" && template) {
        const { installTemplate } = await import("@/ext/templates");
        await installTemplate(template.spec, template.slug, { name: title, log: (l) => console.info("[template]", l) });
      } else if (fromExt?.tool) {
        // A package's project type: a new project, then its tool sets it up in the sandbox.
        const { runExtensionTool } = await import("@/ext/contributions");
        await newProject(title);
        await runExtensionTool(fromExt.pkg, fromExt.tool, { name: title, start: current.id });
      } else if (wp) await createWordPressProject(title, current.id as "plugin" | "theme" | "empty", php);
      else if (isFrameworkKind(kind)) await createFrameworkProject(title, kind);
      else await newProject(title);
      openWpDialog(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const def = typesOf().find((t) => t.kind === kind);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      {/* Desktop: the stack's picture on the left, the form on the right, one fixed height so
          switching stacks never moves the dialog. A phone gets the form alone, as a sheet. */}
      <DialogContent size="lg" className="sm:h-[min(600px,92dvh)] sm:max-w-[920px] sm:flex-row">
        <aside aria-hidden className="relative hidden w-[340px] shrink-0 overflow-hidden border-r bg-surface sm:block">
          <StackPicture kind={kind} className="absolute inset-0" />
          <div key={kind} className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-6 animate-in fade-in duration-300">
            <span className="text-title font-medium tracking-tight">{def?.label}</span>
            <span className="text-xs text-muted-foreground">{def?.hint}</span>
            {isFrameworkKind(kind) && <span className="pt-1 text-xs leading-relaxed text-muted-foreground">The first {FRAMEWORKS[kind].label} project installs its packages, which takes a minute or two.</span>}
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field>
              <FieldLabel htmlFor="np-name">Name</FieldLabel>
              <Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-9 text-ui" onKeyDown={(e) => { if (e.key === "Enter") void go(); }} />
            </Field>

            <div className="flex flex-col gap-1.5">
              <span id="np-stack" className="text-ui font-medium">Stack</span>
              <RadioGroupPrimitive.Root value={kind} onValueChange={(v) => setKind(v as ProjectKind)} aria-labelledby="np-stack" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" disabled={busy}>
                {typesOf().map((t) => (
                  <RadioGroupPrimitive.Item
                    key={t.kind}
                    value={t.kind}
                    title={t.hint}
                    className={cn(
                      "flex h-10 min-w-0 items-center gap-2 rounded-lg border bg-background px-3 text-left outline-none transition-[border-color,box-shadow,background-color] duration-150",
                      "hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/50",
                      "data-[state=checked]:border-foreground data-[state=checked]:bg-accent/60 data-[state=checked]:shadow-[0_0_0_1px_var(--color-foreground)]",
                    )}
                  >
                    <ProjectMark kind={t.kind} className="size-3.5" />
                    <span className="truncate text-ui font-medium">{t.label}</span>
                    {t.ext && <Badge variant="muted" className="h-4 shrink-0 px-1 text-2xs font-normal">Extension</Badge>}
                  </RadioGroupPrimitive.Item>
                ))}
              </RadioGroupPrimitive.Root>
              {/* The picture's caption says this on desktop; a phone has no picture. */}
              <span className="text-xs text-muted-foreground sm:hidden">{def?.hint}</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span id="np-start" className="text-ui font-medium">Start from</span>
              <RadioGroup
                value={current.id}
                onValueChange={(v) => setStart((s) => ({ ...s, [kind]: v }))}
                aria-labelledby="np-start"
                className="-mx-2 gap-0.5"
                disabled={busy}
              >
                {list.map((s) => (
                  <Item key={s.id} asChild size="sm" className="h-10 cursor-pointer flex-nowrap gap-3 px-2 py-0 hover:bg-accent has-data-[state=checked]:bg-accent">
                    <label htmlFor={`np-${s.id}`}>
                      <s.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="shrink-0 text-ui font-medium">{s.label}</span>
                        <span className="truncate text-xs text-muted-foreground">{s.hint}</span>
                      </span>
                      <RadioGroupItem value={s.id} id={`np-${s.id}`} />
                    </label>
                  </Item>
                ))}
              </RadioGroup>
              {current.id === "template" && <TemplateStart value={template} onChange={(t) => { setTemplate(t); setError(null); }} initialSlug={linked} disabled={busy} />}
              {isFrameworkKind(kind) && <p className="pt-1 text-xs text-muted-foreground sm:hidden">The first {FRAMEWORKS[kind].label} project installs its packages, which takes a minute or two.</p>}
              {showVersions && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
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
            {error && <FieldError>{error}</FieldError>}
          </DialogBody>
          <DialogFooter className="items-center">
            <span className="mr-auto text-xs text-muted-foreground max-[420px]:hidden">Projects stay in this browser</span>
            <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
            <Button disabled={busy} onClick={() => void go()}>
              {busy && <Spinner />} {current.cta}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The chosen stack's logo in points (stackScene.ts), re-forming as the stack changes. Loaded with
 *  the dialog; without WebGL the logo is drawn plainly instead. */
function StackPicture({ kind, className }: { kind: ProjectKind; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<StackScene | null>(null);
  const [gl, setGl] = useState<"loading" | "on" | "off">("loading");
  const { resolved } = useTheme();
  const first = useRef(kind);
  first.current = kind;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("../stackScene").then(({ createStackScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      try {
        scene.current = createStackScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: css.getPropertyValue("--foreground").trim(), mark: markOf(first.current) });
        setGl("on");
      } catch (e) { console.warn("[new project] no picture without WebGL", e); setGl("off"); }
    }, () => setGl("off"));
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [resolved]);
  const shown = useRef(kind);
  useEffect(() => {
    if (shown.current === kind) return;
    shown.current = kind;
    scene.current?.show(markOf(kind));
  }, [kind]);
  return (
    <div ref={box} className={className}>
      {gl === "off" && <div className="grid size-full place-items-center pb-16"><ProjectMark kind={kind} className="size-20 text-muted-foreground/50" /></div>}
    </div>
  );
}
