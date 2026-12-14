import { useEffect, useEffectEvent, useRef, useState } from "react";
// The project-type cards are whole-card radios with artwork, which shadcn has no part for: Radix directly.
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { Archive, FolderInput, GitBranch, Globe, LayoutGrid, LayoutTemplate, Link2, Plug, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { newProject, useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { cn } from "@/ui/utils";
import { createWordPressProject } from "@/wp/actions";
import { openWpDialog, useWpDialog } from "@/wp/dialogs";
import { DEFAULT_PHP, type PhpVersion } from "@/wp/protocol";
import { slugOf } from "@/wp/starter";
import type { ProjectKind } from "@/projects";
import { projectKinds, type ProjectStart } from "@/kinds";
import { pickFolder } from "../ImportFolderDialog";
import { markOf, ProjectMark } from "./ProjectMark";
import { PhpPicker } from "./PhpPicker";
import { RestoreFlow } from "./RestoreFlow";
import type { StackScene } from "../stackScene";
import { useTheme } from "@/ui/theme";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";
import { createFrameworkProject } from "@/frameworkProject";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { TemplateStart, useTemplates, type TemplatePick } from "../packages/TemplateStart";
import { extensionStart } from "@/ext/contributions";

// The kinds and their starts come from the registry (src/kinds.ts); the icons are the dialog's.
type Start = ProjectStart & { icon: LucideIcon };
const ICONS: Record<string, LucideIcon> = { starter: Sparkles, github: GitBranch, folder: FolderInput, plugin: Plug, theme: LayoutTemplate, empty: Globe, live: Link2, backup: Archive };
const STARTER: Start[] = [{ id: "starter", label: "Starter app", hint: "A small page to build on", icon: Sparkles, cta: "Create" }];
const startsOf = (kind: ProjectKind): Start[] | undefined => projectKinds.get(kind)?.starts.map((s) => ({ ...s, icon: ICONS[s.id] ?? Sparkles }));
const typesOf = () => projectKinds.list().map((k) => ({ kind: k.id as ProjectKind, label: k.label, hint: k.hint, ext: k.origin.kind === "extension" }));
/** Next.js apps can also start from a package's template (TemplateStart). */
const TEMPLATE: Start = { id: "template", label: "Template", hint: "Ready-made apps from packages", icon: LayoutGrid, cta: "Create" };
/** Template sits second for Next.js, and only when there is one to pick (or a link asked for one). */
const withTemplate = (kind: ProjectKind, list: Start[], offer: boolean) => (kind === "next" && offer ? [list[0], TEMPLATE, ...list.slice(1)] : list);

/** A whole-card radio, shared by the stack and start pickers so they read as one control. */
const CARD = cn(
  "rounded-lg border bg-background text-left outline-none transition-[border-color,box-shadow,background-color] duration-150",
  "hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60",
  "data-[state=checked]:border-foreground data-[state=checked]:bg-accent/60 data-[state=checked]:shadow-[0_0_0_1px_var(--color-foreground)]",
);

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
  /** The wizard's page: the choices, or a WordPress backup's file and restore. */
  const [page, setPage] = useState<"choose" | "backup">("choose");
  const linked = open ? d.template : undefined;

  // Each time it opens, it starts over.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setName(`Project ${count + 1}`); setError(null); setBusy(false); setTemplate(null); setPage("choose"); }
    // /app?template=<slug>: a Next.js app, starting from that template.
    if (linked) { setKind("next"); setStart((s) => ({ ...s, next: "template" })); }
    // /app?stack=<kind>: that stack picked, when it's one this app has.
    else if (open && d.stack && projectKinds.get(d.stack)) setKind(d.stack as ProjectKind);
  }

  const templates = useTemplates();
  const list = withTemplate(kind, startsOf(kind) ?? STARTER, !!templates?.length || !!linked);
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
      if (current.id === "backup") { setPage("backup"); return; }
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

        {page === "backup" ? (
          <div key="backup" className="flex min-h-0 min-w-0 flex-1 flex-col animate-in fade-in slide-in-from-right-2 duration-200">
            <DialogHeader>
              <DialogTitle>Restore a backup</DialogTitle>
              <DialogDescription>Into {name.trim() || `Project ${count + 1}`}, in this browser. You're signed in as a new admin, so the backup's passwords don't matter.</DialogDescription>
            </DialogHeader>
            <RestoreFlow name={name} php={php} onBusy={setBusy} onBack={() => setPage("choose")} onClose={() => openWpDialog(null)} />
          </div>
        ) : (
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
                    className={cn(CARD, "flex h-10 min-w-0 items-center gap-2 px-3")}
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
              <RadioGroupPrimitive.Root
                value={current.id}
                onValueChange={(v) => setStart((s) => ({ ...s, [kind]: v }))}
                aria-labelledby="np-start"
                className="flex flex-wrap gap-1.5"
                disabled={busy}
              >
                {list.map((s) => (
                  <RadioGroupPrimitive.Item key={s.id} value={s.id} title={s.hint} className={cn(CARD, "group flex h-9 min-w-0 items-center gap-2 px-3")}>
                    <s.icon className="size-3.5 shrink-0 text-muted-foreground transition-colors group-data-[state=checked]:text-foreground" aria-hidden />
                    <span className="truncate text-ui font-medium">{s.label}</span>
                  </RadioGroupPrimitive.Item>
                ))}
              </RadioGroupPrimitive.Root>
              {/* What the chosen one is, once, under the row. */}
              <p className="text-xs text-muted-foreground">{current.hint}</p>
              {current.id === "template" && <TemplateStart value={template} onChange={(t) => { setTemplate(t); setError(null); }} initialSlug={linked} disabled={busy} />}
              {isFrameworkKind(kind) && <p className="pt-1 text-xs text-muted-foreground sm:hidden">The first {FRAMEWORKS[kind].label} project installs its packages, which takes a minute or two.</p>}
              {showVersions && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
                  <PhpPicker value={php} onChange={setPhp} disabled={busy} />
                  {(current.id === "plugin" || current.id === "theme") && (
                    <code className="min-w-0 truncate font-mono text-2xs text-muted-foreground">
                      {current.id === "plugin" ? "plugins" : "themes"}/{slugOf(name || "my-site")}
                    </code>
                  )}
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
        )}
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
  const markNow = useEffectEvent(() => markOf(kind));
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    void import("../stackScene").then(({ createStackScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      try {
        scene.current = createStackScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: css.getPropertyValue("--foreground").trim(), mark: markNow() });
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
