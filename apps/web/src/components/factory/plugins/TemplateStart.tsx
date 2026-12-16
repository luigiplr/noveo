// New project › Template: the templates of installed packages (the parts left on), then the
// hub's. They're picked in their own dialog (TemplatesDialog); the New project dialog shows the
// pick, and Create makes the project (src/plugins/templates.ts).
import { useEffect, useMemo, useRef } from "react";
import LayoutTemplate from "lucide-react/icons/layout-template";
import { Button } from "@/components/ui/button";
import { templateSlug, titleOf } from "@/plugins/describe";
import { imageUrl } from "@/plugins/packageImage";
import { selectParts } from "@/plugins/parts";
import { useHub, useInstalled } from "@/plugins/ui";
import { cn } from "@/ui/utils";

/** A template to start from: its package (a spec installTemplate takes), hub slug and picture. */
export type TemplatePick = { spec: string; slug: string; name: string; description: string; image?: string; from: string; pkg: string; installed: boolean };

/** Installed packages' templates, then the hub's; null while either is loading. */
export function useTemplates(): TemplatePick[] | null {
  const installed = useInstalled();
  const { entries, error } = useHub();
  return useMemo(() => {
    if (!installed) return null;
    const mine: TemplatePick[] = installed.filter((e) => e.enabled).flatMap((e) => {
      const paths = selectParts(e.parts, e.filter).templates;
      return paths.map((path) => {
        const declared = e.manifest.contributes.templates.find((t) => t.files === path);
        // A template's own picture, else the package's when this is its only template.
        const image = imageUrl({ image: declared?.image ?? (paths.length === 1 && typeof e.manifest.image === "string" ? e.manifest.image : undefined), source: e.source });
        return { spec: e.source, slug: templateSlug(e.name, path), name: declared?.label ?? path.split("/").at(-1)!, description: declared?.description ?? "", ...(image ? { image } : {}), from: titleOf(e.manifest), pkg: e.name, installed: true };
      });
    });
    if (!entries && !error) return mine.length ? mine : null;
    const have = new Set(mine.map((t) => t.slug));
    const hub: TemplatePick[] = (entries ?? []).filter((e) => e.compatible).flatMap((e) =>
      e.templates.filter((t) => !have.has(t.slug)).map((t) => {
        const image = e.templates.length === 1 ? imageUrl(e) : undefined;
        return { spec: e.source, slug: t.slug, name: t.name, description: t.description || e.description, ...(image ? { image } : {}), from: titleOf(e), pkg: e.name, installed: false };
      }));
    return [...mine, ...hub];
  }, [installed, entries, error]);
}

/** A template link (/app?template=<slug>) picks its template once the lists are in. */
export function useLinkedTemplate(slug: string | undefined, value: TemplatePick | null, onChange: (t: TemplatePick) => void) {
  const all = useTemplates();
  useEffect(() => {
    if (!slug || value || !all) return;
    const hit = all.find((t) => t.slug === slug);
    if (hit) onChange(hit);
  }, [slug, all]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** A template's picture: its screenshot, or a quiet tile when the package has none. */
export function TemplateThumb({ t, className }: { t: Pick<TemplatePick, "image">; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block overflow-hidden rounded-md border bg-muted", className)}>
      {t.image
        ? <img src={t.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover object-top" />
        : <LayoutTemplate className="absolute inset-0 m-auto size-5 text-muted-foreground/60" />}
    </span>
  );
}

/** The picked template under Start from, with a way back to the list. */
export function TemplateSummary({ t, onChange, disabled }: { t: TemplatePick; onChange: () => void; disabled?: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  // A new pick may land below the fold when the stack list is long.
  useEffect(() => row.current?.scrollIntoView({ block: "nearest" }), [t.slug]);
  return (
    <div ref={row} className="flex items-center gap-3 rounded-lg border bg-card p-2 animate-in fade-in duration-200">
      <TemplateThumb t={t} className="h-10 w-16 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-ui font-medium">{t.name}</span>
        <span className="truncate font-mono text-2xs text-muted-foreground">{t.pkg}</span>
      </div>
      <Button variant="outline" size="sm" onClick={onChange} disabled={disabled}>Change</Button>
    </div>
  );
}
