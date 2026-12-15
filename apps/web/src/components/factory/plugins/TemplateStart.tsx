// New project › Template: the templates of installed packages (the parts left on), then the
// hub's. Picking one only chooses it; Create makes the project (src/plugins/templates.ts).
import { useEffect, useMemo, useState } from "react";
import Search from "lucide-react/icons/search";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { templateSlug, titleOf } from "@/plugins/describe";
import { selectParts } from "@/plugins/parts";
import { useHub, useInstalled } from "@/plugins/ui";
import { cn } from "@/ui/utils";

/** A template to start from: its package (a spec installTemplate takes) and its hub slug. */
export type TemplatePick = { spec: string; slug: string; name: string; from: string; installed: boolean };

/** Installed packages' templates, then the hub's; null while either is loading. */
export function useTemplates(): TemplatePick[] | null {
  const installed = useInstalled();
  const { entries, error } = useHub();
  return useMemo(() => {
    if (!installed) return null;
    const mine: TemplatePick[] = installed.filter((e) => e.enabled).flatMap((e) =>
      selectParts(e.parts, e.filter).templates.map((path) => {
        const declared = e.manifest.contributes.templates.find((t) => t.files === path);
        return { spec: e.source, slug: templateSlug(e.name, path), name: declared?.label ?? path.split("/").at(-1)!, from: titleOf(e.manifest), installed: true };
      }));
    if (!entries && !error) return mine.length ? mine : null;
    const have = new Set(mine.map((t) => t.slug));
    const hub: TemplatePick[] = (entries ?? []).filter((e) => e.compatible).flatMap((e) =>
      e.templates.filter((t) => !have.has(t.slug)).map((t) => ({ spec: e.source, slug: t.slug, name: t.name, from: titleOf(e), installed: false })));
    return [...mine, ...hub];
  }, [installed, entries, error]);
}

export function TemplateStart({ value, onChange, initialSlug, disabled }: { value: TemplatePick | null; onChange: (t: TemplatePick | null) => void; initialSlug?: string; disabled?: boolean }) {
  const all = useTemplates();
  const [q, setQ] = useState("");
  // A template link picks its template once the lists are in.
  useEffect(() => {
    if (!initialSlug || value || !all) return;
    const hit = all.find((t) => t.slug === initialSlug);
    if (hit) onChange(hit);
  }, [initialSlug, all]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!all) return <div className="space-y-1.5 pl-9"><Skeleton className="h-8" /><Skeleton className="h-8" /></div>;
  if (!all.length) return <p className="pl-9 text-xs text-muted-foreground">No templates yet. Plugins with templates show up here.</p>;
  const words = q.trim().toLowerCase();
  const shown = words ? all.filter((t) => `${t.name} ${t.from}`.toLowerCase().includes(words)) : all;
  return (
    <div className="space-y-2 pl-9">
      {all.length > 6 && (
        <InputGroup className="h-8">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a template" aria-label="Find a template" className="text-ui" />
        </InputGroup>
      )}
      <RadioGroup
        value={value?.slug ?? ""}
        onValueChange={(slug) => onChange(all.find((t) => t.slug === slug) ?? null)}
        aria-label="Template"
        className="max-h-44 gap-0.5 overflow-y-auto"
        disabled={disabled}
      >
        {shown.map((t) => (
          <label key={t.slug} htmlFor={`tpl-${t.slug}`} className={cn("flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-accent", value?.slug === t.slug && "bg-accent")}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ui">{t.name}</span>
              <span className="block truncate text-2xs text-muted-foreground">{t.from}</span>
            </span>
            {t.installed && <Badge variant="muted" className="font-normal">Installed</Badge>}
            <RadioGroupItem value={t.slug} id={`tpl-${t.slug}`} />
          </label>
        ))}
        {!shown.length && <p className="py-2 text-xs text-muted-foreground">Nothing matches “{q.trim()}”.</p>}
      </RadioGroup>
    </div>
  );
}
