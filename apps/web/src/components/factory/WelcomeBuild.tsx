// The welcome's "What are we building today?" (WelcomeDialog.tsx, first visit only): a web app, a
// mobile app or a WordPress site, and for a web app its framework (Next.js unless picked).
// The choice becomes the first project's kind as the welcome closes (src/ui/firstProject.ts).
// The stacks come from the project kind registry (src/kinds.ts), as in the New project dialog.
import { useEffect, useState } from "react";
import { clearPendingLink, pendingLink } from "@/plugins/deepLink";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import AppWindow from "lucide-react/icons/app-window";
import Check from "lucide-react/icons/check";
import Smartphone from "lucide-react/icons/smartphone";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/ui/utils";
import { projectKinds, type ProjectKind } from "@/kinds";
import { isMobileKind } from "@/ui/previewDevice";
import { ProjectMark } from "./wp/ProjectMark";

export type Area = "web" | "mobile" | "wordpress";

const AREAS: Array<{ id: Area; label: string; hint: string; icon?: LucideIcon; mark?: ProjectKind }> = [
  { id: "web", label: "Web app", hint: "Sites and apps", icon: AppWindow },
  { id: "wordpress", label: "WordPress", hint: "Plugins, themes", mark: "wordpress" },
  { id: "mobile", label: "Mobile app", hint: "iOS and Android", icon: Smartphone },
];

/** The built-in web stacks, in the registry's order (Next.js first). */
const webKinds = () =>
  projectKinds.list().filter((k) => k.origin.kind !== "extension" && k.id !== "wordpress" && !isMobileKind(k.id)).map((k) => ({ id: k.id, label: k.label }));

const labelOf = (kind: ProjectKind) => projectKinds.get(kind)?.label ?? kind;

export type BuildChoiceState = { area: Area; web: ProjectKind; kind: ProjectKind; setArea: (a: Area) => void; setWeb: (k: ProjectKind) => void };

/** The choice that makes a project of `kind` (Next.js for one the choice doesn't offer). */
export function choiceFor(kind: ProjectKind | null | undefined): { area: Area; web: ProjectKind } {
  if (!kind || !projectKinds.get(kind)) return { area: "web", web: "next" };
  if (kind === "wordpress") return { area: "wordpress", web: "next" };
  if (isMobileKind(kind)) return { area: "mobile", web: "next" };
  return webKinds().some((k) => k.id === kind) ? { area: "web", web: kind } : { area: "web", web: "next" };
}

/** Where a /app?stack=<kind> link (a platform page's button) points, as a starting choice. */
function linked(): { area: Area; web: ProjectKind } {
  const link = pendingLink();
  return choiceFor(link?.kind === "stack" ? link.id : null);
}

/** The choice so far, kept for this tab so a reload mid-tour (#welcome-build) keeps it. */
const KEPT = "noveo.welcome.build";
function kept(): { area: Area; web: ProjectKind } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { area?: Area; web?: ProjectKind } | null;
    if (v && AREAS.some((a) => a.id === v.area) && webKinds().some((k) => k.id === v.web)) return { area: v.area!, web: v.web! };
  } catch {}
  return null;
}

export const kindOf = (area: Area, web: ProjectKind): ProjectKind => (area === "web" ? web : area === "mobile" ? "expo" : "wordpress");

export function useBuildChoice(): BuildChoiceState {
  // A link's stack first (it's why they came), then what this tab picked before a reload.
  const [start] = useState(() => (pendingLink()?.kind === "stack" ? linked() : kept() ?? linked()));
  // The welcome answers the link itself: New project doesn't open over the app as well.
  useEffect(() => { if (pendingLink()?.kind === "stack") clearPendingLink(); }, []);
  const [area, setArea] = useState<Area>(start.area);
  const [web, setWeb] = useState<ProjectKind>(start.web);
  useEffect(() => { try { sessionStorage.setItem(KEPT, JSON.stringify({ area, web })); } catch {} }, [area, web]);
  return { area, web, kind: kindOf(area, web), setArea, setWeb };
}

/** A card's selected look: a quieter border and tint than New project's, with a check in the corner. */
const AREA_CARD = cn(
  "group relative flex min-w-0 flex-col items-start gap-2.5 rounded-xl border bg-background p-3 text-left outline-none",
  "transition-[border-color,background-color] duration-150 hover:border-foreground/25 focus-visible:ring-[3px] focus-visible:ring-ring/50",
  "data-[state=checked]:border-foreground/70 data-[state=checked]:bg-foreground/[0.04]",
);
/** The selected framework is filled; the rest are quiet. */
const FRAMEWORK_CHIP = cn(
  "flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium text-muted-foreground outline-none",
  "transition-colors duration-150 hover:border-foreground/25 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
  "data-[state=checked]:border-foreground data-[state=checked]:bg-foreground data-[state=checked]:text-background",
);

/** The three kinds of project, then a web app's framework. Arrow keys stay in the choice, not the step. */
export function BuildChoice({ choice, className }: { choice: Omit<BuildChoiceState, "kind">; className?: string }) {
  const keepArrows = (e: React.KeyboardEvent) => { if (e.key.startsWith("Arrow")) e.stopPropagation(); };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- only keeps the radios' arrow keys from turning the step
    <div className={cn("mt-6 space-y-5", className)} onKeyDown={keepArrows}>
      <RadioGroupPrimitive.Root value={choice.area} onValueChange={(v) => choice.setArea(v as Area)} aria-label="What you're building" className="grid grid-cols-3 gap-2">
        {AREAS.map((a) => (
          <RadioGroupPrimitive.Item key={a.id} value={a.id} className={AREA_CARD}>
            <span className="grid size-8 place-items-center rounded-lg border bg-surface text-foreground/80 transition-colors group-data-[state=checked]:text-foreground">
              {a.icon ? <a.icon className="size-4" /> : <ProjectMark kind={a.mark} className="size-4" />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-ui font-medium">{a.label}</span>
              <span className="mt-0.5 block truncate text-2xs text-muted-foreground">{a.hint}</span>
            </span>
            <RadioGroupPrimitive.Indicator className="absolute top-3 right-3 grid size-4 place-items-center rounded-full bg-foreground text-background animate-in fade-in zoom-in-75 duration-150">
              <Check className="size-2.5" strokeWidth={3.5} />
            </RadioGroupPrimitive.Indicator>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
      {/* One height for all three, so picking one never moves the buttons below. */}
      <div className="min-h-[86px]">
        {choice.area === "web" ? (
          <div key="web" className="animate-in fade-in duration-200">
            <p id="wl-framework" className="mb-2 text-2xs font-medium text-muted-foreground">Framework</p>
            <RadioGroupPrimitive.Root value={choice.web} onValueChange={choice.setWeb} aria-labelledby="wl-framework" className="flex flex-wrap gap-1.5">
              {webKinds().map((k) => (
                <RadioGroupPrimitive.Item key={k.id} value={k.id} className={FRAMEWORK_CHIP}>
                  <ProjectMark kind={k.id} className="size-3" />
                  {k.label}
                </RadioGroupPrimitive.Item>
              ))}
            </RadioGroupPrimitive.Root>
          </div>
        ) : (
          <p key={choice.area} className="pt-0.5 text-sm leading-relaxed text-muted-foreground animate-in fade-in duration-200">
            {choice.area === "mobile" ? "An Expo app for iOS and Android, previewed as a phone." : "A plugin with a test site around it, running in this tab."}
          </p>
        )}
      </div>
    </div>
  );
}

/** The device a kind is shown on: a phone for a mobile app, a laptop's browser for the rest. */
export type Device = "laptop" | "phone";
export const deviceOf = (kind: ProjectKind): Device => (isMobileKind(kind) ? "phone" : "laptop");
/**
 * Where the scene puts the logo so it sits on the device's screen: its size and its middle's
 * height (welcomeScene.ts setStack). The frames below are placed in shares of the picture, whose
 * shape is fixed (16:10 on this step), so these hold at every width.
 */
export const PLACE: Record<Device, { scale: number; center: number }> = {
  laptop: { scale: 0.95, center: 0.5 },
  phone: { scale: 0.7, center: 0.5 },
};

/**
 * The step's picture round the scene (which draws the logo in points): a laptop with a browser's
 * chrome, or a phone, with the stack's name in its address bar or on its screen. The logo itself
 * is drawn here only where there is no scene (no WebGL, or three still loading).
 */
export function BuildArt({ kind, mark }: { kind: ProjectKind; mark: boolean }) {
  const device = deviceOf(kind);
  const line = "border-foreground/25";
  return (
    <div className="pointer-events-none absolute inset-0">
      {/* The laptop: one drawing (Laptop below), 84% of the picture's width, its screen's middle at PLACE.laptop.center. */}
      <div className={cn("absolute top-[8%] left-1/2 w-[84%] -translate-x-1/2 transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none", device === "laptop" ? "scale-100 opacity-100" : "scale-95 opacity-0")}>
        <span aria-hidden className="absolute inset-x-[6%] -bottom-[3%] h-[8%] rounded-[50%] bg-foreground/10 blur-md" />
        <Laptop label={labelOf(kind)} />
      </div>
      {/* The phone: a tall screen, its island and home indicator, the name low on its screen. */}
      <div className={cn("absolute top-[4%] left-1/2 aspect-[49/100] h-[92%] -translate-x-1/2 rounded-[24px] border transition-[opacity,scale] duration-300 ease-out motion-reduce:transition-none", line, device === "phone" ? "scale-100 opacity-100" : "scale-95 opacity-0")}>
        <span className="absolute top-[5%] left-1/2 h-[4%] w-[30%] -translate-x-1/2 rounded-full bg-foreground/20" />
        <span key={kind} className="wl-step absolute inset-x-0 bottom-[11%] truncate px-2 text-center text-[9px] leading-none font-medium text-muted-foreground">{labelOf(kind)}</span>
        <span className="absolute bottom-[4%] left-1/2 h-[1.5%] w-[34%] -translate-x-1/2 rounded-full bg-foreground/25" />
      </div>
      {mark && (
        <div key={kind} className="wl-step absolute inset-x-0 grid place-items-center" style={{ top: `${PLACE[device].center * 100}%`, transform: "translateY(-50%)" }}>
          <ProjectMark kind={kind} className={cn("text-foreground", device === "phone" ? "size-8" : "size-10")} />
        </div>
      )}
    </div>
  );
}

/**
 * A laptop, drawn to scale (700×420): a lid with a bezel, camera and screen; a browser's bar on the
 * screen with the stack's name in its address; a base that widens to the front, with its notch.
 * Lines stay 1px at any size; colours are the text colour at low strengths, so it suits both themes.
 */
function Laptop({ label }: { label: string }) {
  const thin = { vectorEffect: "non-scaling-stroke" as const, strokeWidth: 1 };
  return (
    <svg viewBox="0 0 700 420" className="relative block w-full text-foreground" aria-hidden>
      {/* Lid and screen */}
      <path fillRule="evenodd" d="M60 0.5h580a20 20 0 0 1 20 20v350a20 20 0 0 1-20 20H60a20 20 0 0 1-20-20v-350a20 20 0 0 1 20-20zM60 14a8 8 0 0 0-8 8v352a8 8 0 0 0 8 8h580a8 8 0 0 0 8-8V22a8 8 0 0 0-8-8z" className="fill-foreground/[0.04]" />
      <rect x="40" y="0.5" width="620" height="390" rx="20" className="fill-none stroke-foreground/30" {...thin} />
      {/* No fill: the scene's points show through the screen (this drawing lies over the canvas). */}
      <rect x="52" y="14" width="596" height="368" rx="8" className="fill-none stroke-foreground/12" {...thin} />
      <circle cx="350" cy="7.5" r="2" className="fill-foreground/25" />
      {/* The browser's bar */}
      <path d="M52 22a8 8 0 0 1 8-8h580a8 8 0 0 1 8 8v30H52z" className="fill-foreground/[0.05]" />
      <line x1="52" y1="52" x2="648" y2="52" className="stroke-foreground/12" {...thin} />
      <circle cx="72" cy="33" r="4.5" className="fill-foreground/25" />
      <circle cx="88" cy="33" r="4.5" className="fill-foreground/25" />
      <circle cx="104" cy="33" r="4.5" className="fill-foreground/25" />
      <rect x="215" y="21" width="270" height="24" rx="12" className="fill-foreground/[0.07]" />
      <text key={label} x="350" y="39" textAnchor="middle" fontSize="17" className="wl-step fill-muted-foreground font-medium">{label}</text>
      {/* Hinge and base */}
      <path d="M2 392h696l-6 18.5a9 9 0 0 1-8.6 6.5H16.6a9 9 0 0 1-8.6-6.5z" className="fill-foreground/[0.06] stroke-foreground/30" {...thin} />
      <path d="M300 392h100v2.5a3.5 3.5 0 0 1-3.5 3.5h-93a3.5 3.5 0 0 1-3.5-3.5z" className="fill-foreground/20" />
    </svg>
  );
}
