import { siAstro, siHtml5, siNextdotjs, siNuxt, siReactrouter, siSvelte, siVite, siWordpress, type SimpleIcon } from "simple-icons";
import { cn } from "@/ui/utils";
import type { ProjectKind } from "@/projects";

const MARKS: Record<ProjectKind, SimpleIcon> = {
  next: siNextdotjs,
  wordpress: siWordpress,
  vite: siVite,
  static: siHtml5,
  astro: siAstro,
  sveltekit: siSvelte,
  nuxt: siNuxt,
  "react-router": siReactrouter,
};

/** A project kind's mark (simple-icons), in the text color. */
export function ProjectMark({ kind, className }: { kind?: ProjectKind; className?: string }) {
  const icon = MARKS[kind ?? "next"] ?? siNextdotjs;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("size-3.5 shrink-0 fill-current", className)}>
      <path d={icon.path} />
    </svg>
  );
}
