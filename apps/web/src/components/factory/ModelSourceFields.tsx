// The AI provider form's fields (base URL, headers, model) and the notes on what is wrong.
// The list of providers and the form's header are ./ProviderList.tsx.
import { useState } from "react";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import Info from "lucide-react/icons/info";
import Plus from "lucide-react/icons/plus";
import RotateCw from "lucide-react/icons/rotate-cw";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import X from "lucide-react/icons/x";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type { ModelSettings } from "@/ui/settings";
import { cn } from "@/ui/utils";

export function BaseUrl({ draft, patch, touch, error }: { draft: ModelSettings; patch: (p: Partial<ModelSettings>) => void; touch: (f: string) => void; error?: string }) {
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor="base-url">Base URL</FieldLabel>
      <Input
        id="base-url"
        value={draft.baseUrl}
        onBlur={() => touch("baseUrl")}
        aria-invalid={!!error}
        onChange={(e) => patch({ baseUrl: e.target.value.trim() })}
        spellCheck={false}
        className="font-mono text-xs"
      />
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}

export function Headers({ draft, patch }: { draft: ModelSettings; patch: (p: Partial<ModelSettings>) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <Label className="text-ui">Headers</Label>
        <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={() => patch({ headers: [...draft.headers, { key: "", value: "" }] })}>
          <Plus className="size-3.5" /> Add
        </Button>
      </div>
      {draft.headers.length === 0 ? (
        <p className="text-xs text-muted-foreground">None.</p>
      ) : (
        <div className="space-y-1.5">
          {draft.headers.map((h, i) => (
            <div key={i} className="flex gap-1.5">
              <Input value={h.key} placeholder="Name" spellCheck={false} onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })} className="h-8 w-2/5 font-mono text-xs" />
              <Input value={h.value} placeholder="Value" spellCheck={false} onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} className="h-8 flex-1 font-mono text-xs" />
              <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Remove header" onClick={() => patch({ headers: draft.headers.filter((_, j) => j !== i) })}>
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The model: a combobox (Popover + cmdk) over the source's list, loaded on its own; any typed id can be used. */
export function ModelField({ value, onChange, error, models, loading, loadError, onRetry }: {
  value: string; onChange: (v: string) => void; onBlur?: () => void; error?: string;
  models: string[] | null; loading: boolean; loadError: string | null; onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const typed = q.trim();
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor="model">Model</FieldLabel>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setQ(""); }}>
        <PopoverTrigger asChild>
          <button
            id="model"
            type="button"
            // oxlint-disable-next-line jsx-a11y/role-has-required-aria-props -- PopoverTrigger sets aria-controls
            role="combobox"
            aria-expanded={open}
            aria-invalid={!!error}
            className="flex h-9 w-full items-center gap-2 rounded-md border bg-background px-3 text-left font-mono text-xs shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 aria-invalid:border-destructive dark:bg-input/30"
          >
            <span className={cn("min-w-0 flex-1 truncate", !value && "text-muted-foreground")}>{value || "Choose a model"}</span>
            {loading ? <Spinner className="text-muted-foreground" /> : <ChevronDown className="size-3.5 text-muted-foreground" />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command>
            <CommandInput value={q} onValueChange={setQ} placeholder="Search or type a model id" className="font-mono text-xs" />
            <CommandList className="max-h-72">
              {typed && !(models ?? []).includes(typed) && (
                <CommandGroup>
                  <CommandItem value={`__use ${typed}`} onSelect={() => { onChange(typed); setOpen(false); }} className="font-mono text-xs">
                    Use {typed}
                  </CommandItem>
                </CommandGroup>
              )}
              {loading && !models && <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"><Spinner /> Loading models</div>}
              {models && (
                <CommandGroup>
                  {models.slice(0, 500).map((m) => (
                    <CommandItem key={m} value={m} onSelect={() => { onChange(m); setOpen(false); }} className="font-mono text-xs">
                      <span className="min-w-0 flex-1 truncate">{m}</span>
                      <Check className={cn("size-3.5", m === value ? "opacity-100" : "opacity-0")} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandEmpty>{models ? "No match." : "Type a model id."}</CommandEmpty>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {loadError && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">{loadError}</span>
          <Button variant="link" size="inline" onClick={onRetry} className="shrink-0 text-xs text-foreground"><RotateCw className="size-3" /> Load models</Button>
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}

export function Callout({ level, text, fix }: { level: "error" | "warn" | "info"; text: string; fix?: string }) {
  const Icon = level === "error" ? CircleAlert : level === "warn" ? TriangleAlert : Info;
  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-md border px-3 py-2 text-xs leading-relaxed",
        level === "error" && "border-destructive/30 bg-destructive/5 text-destructive",
        level === "warn" && "border-warn/40 bg-warn/10 text-foreground",
        level === "info" && "bg-surface text-muted-foreground",
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", level === "warn" && "text-warn")} />
      <div>
        <p className={cn(level === "info" && "text-foreground")}>{text}</p>
        {fix && <p className="mt-0.5 text-muted-foreground">{fix}</p>}
      </div>
    </div>
  );
}
