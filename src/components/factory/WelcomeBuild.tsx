// The welcome's "What are you building?" (WelcomeDialog.tsx, first visit only): a web app, a
// mobile app or a WordPress site, and for a web app its framework (Next.js unless picked).
// The choice becomes the first project's kind as the welcome closes (src/ui/firstProject.ts).
// The stacks come from the project kind registry (src/kinds.ts), as in the New project dialog.
import { useEffect, useState } from "react";
import { clearPendingLink, pendingLink } from "@/ext/deepLink";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { AppWindow, Smartphone, type LucideIcon } from "lucide-react";
import { cn } from "@/ui/utils";
import { projectKinds, type ProjectKind } from "@/kinds";
import { isMobileKind } from "@/ui/previewDevice";
import { CHOICE_CARD } from "./choiceCard";
import { ProjectMark } from "./wp/ProjectMark";

type Area = "web" | "mobile" | "wordpress";

const AREAS: Array<{ id: Area; label: string; hint: string; icon?: LucideIcon; mark?: ProjectKind }> = [
  { id: "web", label: "Web app", hint: "Sites and full-stack apps", icon: AppWindow },
  { id: "mobile", label: "Mobile app", hint: "iOS and Android, with Expo", icon: Smartphone },
  { id: "wordpress", label: "WordPress", hint: "Plugins and themes", mark: "wordpress" },
];

/** The built-in web stacks, in the registry's order (Next.js first). */
const webKinds = () =>
  projectKinds.list().filter((k) => k.origin.kind !== "extension" && k.id !== "wordpress" && !isMobileKind(k.id)).map((k) => ({ id: k.id, label: k.label }));

const labelOf = (kind: ProjectKind) => projectKinds.get(kind)?.label ?? kind;

export type BuildChoiceState = { area: Area; web: ProjectKind; kind: ProjectKind; setArea: (a: Area) => void; setWeb: (k: ProjectKind) => void };

/** Where a /app?stack=<kind> link (a platform page's button) points, as a starting choice. */
function linked(): { area: Area; web: ProjectKind } {
  const link = pendingLink();
  const id = link?.kind === "stack" ? link.id : null;
  if (!id || !projectKinds.get(id)) return { area: "web", web: "next" };
  if (id === "wordpress") return { area: "wordpress", web: "next" };
  if (isMobileKind(id)) return { area: "mobile", web: "next" };
  return webKinds().some((k) => k.id === id) ? { area: "web", web: id } : { area: "web", web: "next" };
}

export function useBuildChoice(): BuildChoiceState {
  const [start] = useState(linked);
  // The welcome answers the link itself: New project doesn't open over the app as well.
  useEffect(() => { if (pendingLink()?.kind === "stack") clearPendingLink(); }, []);
  const [area, setArea] = useState<Area>(start.area);
  const [web, setWeb] = useState<ProjectKind>(start.web);
  const kind = area === "web" ? web : area === "mobile" ? "expo" : "wordpress";
  return { area, web, kind, setArea, setWeb };
}

/** The three kinds of project, then a web app's framework. Arrow keys stay in the choice, not the step. */
export function BuildChoice({ choice }: { choice: BuildChoiceState }) {
  const keepArrows = (e: React.KeyboardEvent) => { if (e.key.startsWith("Arrow")) e.stopPropagation(); };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- only keeps the radios' arrow keys from turning the step
    <div className="mt-6 space-y-4" onKeyDown={keepArrows}>
      <RadioGroupPrimitive.Root value={choice.area} onValueChange={(v) => choice.setArea(v as Area)} aria-label="What you're building" className="grid grid-cols-3 gap-2">
        {AREAS.map((a) => (
          <RadioGroupPrimitive.Item key={a.id} value={a.id} className={cn(CHOICE_CARD, "flex min-w-0 flex-col items-start gap-2 p-3")}>
            {a.icon ? <a.icon className="size-[18px] text-foreground/80" /> : <ProjectMark kind={a.mark} className="size-[18px] text-foreground/80" />}
            <span className="min-w-0">
              <span className="block truncate text-ui font-medium">{a.label}</span>
              <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">{a.hint}</span>
            </span>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
      {/* One height for all three, so picking one never moves the buttons below. */}
      <div className="min-h-[76px]">
        {choice.area === "web" ? (
          <RadioGroupPrimitive.Root value={choice.web} onValueChange={choice.setWeb} aria-label="Framework" className="flex flex-wrap gap-1.5">
            {webKinds().map((k) => (
              <RadioGroupPrimitive.Item key={k.id} value={k.id} className={cn(CHOICE_CARD, "flex h-8 items-center gap-1.5 rounded-full px-3 text-ui")}>
                <ProjectMark kind={k.id} className="size-3.5" />
                {k.label}
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroupPrimitive.Root>
        ) : (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {choice.area === "mobile" ? "An Expo app, previewed as a phone." : "A plugin with a test site around it, running in this tab."}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The step's picture over the scene (which draws the logo in points): the stack's name, and the
 * logo itself only where there is no scene (no WebGL, or three still loading).
 */
export function BuildArt({ kind, mark }: { kind: ProjectKind; mark: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0">
      {mark && (
        <div key={kind} className="wl-step absolute inset-0 grid place-items-center pb-6">
          <ProjectMark kind={kind} className="size-12 text-foreground" />
        </div>
      )}
      <span key={`n${kind}`} className="wl-step absolute inset-x-0 bottom-3 text-center text-2xs font-medium tracking-wide text-muted-foreground">{labelOf(kind)}</span>
    </div>
  );
}
