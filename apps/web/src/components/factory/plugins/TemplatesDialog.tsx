// New project › Template opens this: every template as a card with its picture, a search and an
// Installed filter. It stacks on the New project dialog (nested) and hands back the pick.
import { useState } from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import Search from "lucide-react/icons/search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/ui/utils";
import { CHOICE_CARD } from "../choiceCard";
import { TemplateThumb, useTemplates, type TemplatePick } from "./TemplateStart";

type Show = "all" | "installed";

export function TemplatesDialog({ open, onOpenChange, value, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; value: TemplatePick | null; onPick: (t: TemplatePick) => void }) {
  const all = useTemplates();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [picked, setPicked] = useState<string | null>(value?.slug ?? null);
  // Each time it opens it starts from the current pick, with no search.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setPicked(value?.slug ?? null); setQ(""); }
  }

  const anyInstalled = !!all?.some((t) => t.installed);
  const words = q.trim().toLowerCase();
  const shown = (all ?? [])
    .filter((t) => show === "all" || !anyInstalled || t.installed)
    .filter((t) => !words || `${t.name} ${t.description} ${t.from} ${t.pkg}`.toLowerCase().includes(words));
  const chosen = all?.find((t) => t.slug === picked) ?? null;
  const use = (t: TemplatePick | null = chosen) => { if (t) { onPick(t); onOpenChange(false); } };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent nested size="lg" className="sm:h-[min(640px,90dvh)] sm:max-w-[960px]">
        <DialogHeader>
          <DialogTitle>Templates</DialogTitle>
          <DialogDescription>Ready-made Next.js apps from packages</DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 items-center gap-2 px-6 pb-3.5">
          <InputGroup className="h-8 flex-1">
            <InputGroupAddon><Search /></InputGroupAddon>
            <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a template" aria-label="Find a template" className="text-ui" />
          </InputGroup>
          {anyInstalled && (
            <Segmented value={show} onValueChange={setShow} fill={false} options={[{ value: "all", label: "All" }, { value: "installed", label: "Installed" }]} aria-label="Show" />
          )}
        </div>
        <DialogBody className="border-t pt-4">
          {!all ? (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {[0, 1, 2].map((n) => <Skeleton key={n} className="aspect-[16/13] rounded-lg" />)}
            </div>
          ) : !shown.length ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{all.length ? "Nothing matches" : "No templates yet"}</EmptyTitle>
                <EmptyDescription>{all.length ? `No template matches “${q.trim()}”.` : "Packages with templates show up here."}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <RadioGroupPrimitive.Root value={picked ?? ""} onValueChange={setPicked} aria-label="Template" className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3.5">
              {shown.map((t) => (
                <RadioGroupPrimitive.Item
                  key={t.slug}
                  value={t.slug}
                  onDoubleClick={() => use(t)}
                  className={cn(CHOICE_CARD, "group flex min-w-0 items-center gap-3 bg-transparent p-1.5 sm:flex-col sm:items-stretch sm:gap-0")}
                >
                  <TemplateThumb t={t} className="h-16 w-26 shrink-0 sm:aspect-[16/10] sm:h-auto sm:w-full [&_img]:transition-transform [&_img]:duration-300 group-hover:[&_img]:scale-[1.02]" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1 sm:px-1 sm:pt-2.5 sm:pb-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-ui font-medium">{t.name}</span>
                      {t.installed && <Badge variant="muted" className="font-normal">Installed</Badge>}
                    </span>
                    {t.description && <span className="line-clamp-2 text-xs text-muted-foreground sm:min-h-[2lh]">{t.description}</span>}
                    <span className="truncate font-mono text-2xs text-muted-foreground max-sm:hidden">{t.pkg}</span>
                  </span>
                </RadioGroupPrimitive.Item>
              ))}
            </RadioGroupPrimitive.Root>
          )}
        </DialogBody>
        <DialogFooter className="items-center">
          <span className="mr-auto min-w-0 truncate text-xs text-muted-foreground max-sm:hidden">
            {chosen ? `${chosen.name} · ${chosen.pkg}` : all ? `${all.length} templates` : ""}
          </span>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Back</Button>
          <Button disabled={!chosen} onClick={() => use()}>Use template</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
