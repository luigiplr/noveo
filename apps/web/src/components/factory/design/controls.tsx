// The design panel's small controls: a labelled row, a list of Tailwind values, a step field that
// the arrow keys nudge along the spacing scale, a colour picker over the project's theme and
// Tailwind's palette, and the padding-and-margin box.
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { customColor, nudge, spaceValue, SPACING, stepOf, type ColorToken, type Sides } from "@/ui/design/tailwind";
import type { DesignView } from "@/ui/design/session";
import { cn } from "@/ui/utils";

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t px-3 py-3 first:border-t-0">
      <h3 className="text-2xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function Row({ label, children, htmlFor }: { label: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
      <label htmlFor={htmlFor} className="truncate text-xs text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

const NONE = "__none";

/** A Tailwind value from a list; "Default" takes the class away. Unset, it shows what the page has. */
export function ValueSelect({ label, value, options, hint, onChange, disabled }: {
  label: string;
  value: string | null;
  options: [string, string][];
  hint?: string;
  onChange: (v: string | null) => void;
  disabled?: boolean;
}) {
  const known = value === null || options.some(([v]) => v === value);
  const all = known ? options : [...options, [value, value] as [string, string]];
  const shown = value === null ? null : all.find(([v]) => v === value)?.[1];
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
      <SelectTrigger size="sm" aria-label={label} className="h-7 w-full min-w-0 px-2 text-xs shadow-none">
        <SelectValue>{shown ?? <span className="text-muted-foreground">{hint || "Default"}</span>}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        <SelectItem value={NONE} className="text-xs">Default</SelectItem>
        <SelectSeparator />
        {all.map(([v, l]) => <SelectItem key={v} value={v} className="text-xs">{l}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * A spacing step: type `4`, `0.5`, `12px` or `auto`, or press the arrow keys to move along the
 * scale (Shift moves further). Empty takes the class away. The placeholder is what the page has.
 */
export function StepInput({ label, value, hint, onChange, negative, auto, disabled, className, parse = (s) => spaceValue(s, { negative, auto }) }: {
  label: string;
  value: string | null;
  hint?: string;
  onChange: (v: string | null) => void;
  negative?: boolean;
  auto?: boolean;
  disabled?: boolean;
  className?: string;
  parse?: (s: string) => string | null | undefined;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const commit = (raw: string) => {
    setDraft(null);
    const v = parse(raw);
    if (v === undefined) { setBad(true); return; }
    setBad(false);
    if (v !== value) onChange(v);
  };
  return (
    <input
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-invalid={bad || undefined}
      value={draft ?? value ?? ""}
      placeholder={hint || "–"}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => { setDraft(e.target.value); setBad(false); }}
      onBlur={(e) => draft !== null && commit(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); commit(e.currentTarget.value); }
        else if (e.key === "Escape") { setDraft(null); setBad(false); e.currentTarget.blur(); }
        else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const from = draft !== null ? parse(draft) ?? value : value ?? hint ?? null;
          const next = nudge(SPACING, from ?? null, e.key === "ArrowUp" ? 1 : -1, e.shiftKey ? 4 : 1);
          setDraft(null);
          if (next !== value) onChange(next);
        }
      }}
      className={cn(
        "h-6 w-full min-w-0 rounded-md bg-transparent px-1 text-center text-2xs tabular-nums outline-none transition-colors placeholder:text-muted-foreground/70 hover:bg-muted focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive/40",
        className,
      )}
    />
  );
}

/** A text field that keeps what is typed until Enter or leaving it (an image's src, its alt). */
export function CommitInput({ label, value, onCommit, placeholder, disabled, id }: { label: string; value: string; onCommit: (v: string) => void; placeholder?: string; disabled?: boolean; id?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      id={id}
      aria-label={label}
      disabled={disabled}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === "Escape") { setDraft(null); }
      }}
      className="h-7 px-2 text-xs md:text-xs"
    />
  );
}

/** The value's colour for a swatch: a theme token, the palette, or an arbitrary `[#hex]`. */
function swatchOf(value: string | null, colors: DesignView["colors"], computed: string): string {
  if (value === null) return computed;
  if (value.startsWith("[")) return value.slice(1, -1).replace(/_/g, " ");
  const base = value.split("/")[0];
  const all = [...colors.project, ...colors.palette.plain, ...colors.palette.hues.flatMap((h) => h.shades)];
  const hit = all.find((t) => t.name === base)?.value;
  if (hit) return hit;
  if (base === "white") return "#fff";
  if (base === "black") return "#000";
  if (base === "transparent") return "transparent";
  return computed;
}

const Swatch = ({ color, className }: { color: string; className?: string }) => (
  <span
    aria-hidden
    className={cn("size-4 shrink-0 rounded-[4px] border border-foreground/15 bg-[length:8px_8px]", className)}
    style={{ backgroundColor: color, backgroundImage: color === "transparent" ? "repeating-conic-gradient(var(--muted) 0% 25%, transparent 0% 50%)" : undefined }}
  />
);

/** A hex for the native colour input, from whatever the page computed (rgb(), oklch()…). */
function hexOf(css: string): string {
  try {
    const c = document.createElement("canvas").getContext("2d");
    if (!c) return "#000000";
    c.fillStyle = "#000";
    c.fillStyle = css;
    const v = String(c.fillStyle);
    return v.startsWith("#") ? v.slice(0, 7) : "#000000";
  } catch {
    return "#000000";
  }
}

/** A colour from the project's theme first, then Tailwind's palette, or one typed in. */
export function ColorField({ label, value, computed, colors, onChange, disabled }: {
  label: string;
  value: string | null;
  computed: string;
  colors: DesignView["colors"];
  onChange: (v: string | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  // Closing it clears what was typed.
  if (!open && typed) setTyped("");
  const color = swatchOf(value, colors, computed);
  const name = value === null ? "Default" : value.startsWith("[") ? value.slice(1, -1).replace(/_/g, " ") : value;
  const pick = (v: string | null) => { onChange(v); };
  const tokenButton = (t: ColorToken, size = "size-5") => (
    <button
      key={t.name}
      type="button"
      title={t.name}
      aria-label={t.name}
      aria-pressed={value === t.name}
      onClick={() => pick(t.name)}
      className={cn(size, "rounded-[4px] border border-foreground/10 outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-1 aria-pressed:ring-offset-popover")}
      style={{ backgroundColor: t.value }}
    />
  );
  const custom = customColor(typed);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label}: ${name}`}
          className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md border border-input px-2 text-left text-xs outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 dark:bg-input/30"
        >
          <Swatch color={color} />
          <span className={cn("truncate", value === null && "text-muted-foreground")}>{name}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <div className="flex flex-col gap-3 p-3">
          {colors.project.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-2xs font-medium text-muted-foreground">Theme</span>
              <div className="flex flex-wrap gap-1.5">{colors.project.map((t) => tokenButton(t, "size-6"))}</div>
            </div>
          )}
          {colors.palette.hues.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-2xs font-medium text-muted-foreground">Palette</span>
              <div className="flex gap-1.5">
                {[...colors.palette.plain.filter((t) => /^(white|black)$/.test(t.name)), { name: "transparent", value: "transparent" }].map((t) => (
                  <button key={t.name} type="button" title={t.name} aria-label={t.name} aria-pressed={value === t.name} onClick={() => pick(t.name)} className="flex h-6 items-center gap-1.5 rounded-md border px-1.5 text-2xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground">
                    <Swatch color={t.value} className="size-3.5" />{t.name}
                  </button>
                ))}
              </div>
              <ScrollArea className="h-40 pr-2">
                <div className="flex flex-col gap-[3px]">
                  {colors.palette.hues.map((h) => (
                    <div key={h.hue} className="grid grid-cols-11 gap-[3px]">
                      {h.shades.map((t) => tokenButton(t, "aspect-square w-full"))}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <label className="relative size-7 shrink-0 overflow-hidden rounded-md border" title="Choose a colour">
              <span className="absolute inset-0" style={{ backgroundColor: color }} />
              <input type="color" aria-label="Choose a colour" value={hexOf(color)} onChange={(e) => pick(customColor(e.target.value) ?? null)} className="absolute inset-0 cursor-pointer opacity-0" />
            </label>
            <Input
              aria-label="Colour value"
              value={typed}
              placeholder="#1f2937"
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && custom) { e.preventDefault(); pick(custom); setOpen(false); } }}
              aria-invalid={typed && !custom ? true : undefined}
              className="h-7 px-2 font-mono text-xs md:text-xs"
            />
          </div>
        </div>
        <div className="flex justify-end border-t px-2 py-1.5">
          <button type="button" onClick={() => { pick(null); setOpen(false); }} className="rounded-md px-2 py-1 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40">
            Use default
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const SIDE_NAMES = { t: "top", r: "right", b: "bottom", l: "left" } as const;

/** Margin around padding around the element, one field per side, as in the browser's devtools. */
export function SpacingBox({ padding, margin, computed, size, onChange, disabled }: {
  padding: Sides;
  margin: Sides;
  computed: Record<string, string>;
  /** The element's drawn size, shown in the middle. */
  size: { w: number; h: number };
  onChange: (kind: "p" | "m", side: keyof Sides, v: string | null) => void;
  disabled?: boolean;
}) {
  const hint = (kind: "p" | "m", side: keyof Sides) => stepOf(computed[`${kind === "p" ? "padding" : "margin"}${{ t: "Top", r: "Right", b: "Bottom", l: "Left" }[side]}`] ?? "") || "0";
  const field = (kind: "p" | "m", side: keyof Sides) => (
    <StepInput
      label={`${kind === "p" ? "Padding" : "Margin"} ${SIDE_NAMES[side]}`}
      value={(kind === "p" ? padding : margin)[side]}
      hint={hint(kind, side)}
      negative={kind === "m"}
      auto={kind === "m"}
      disabled={disabled}
      onChange={(v) => onChange(kind, side, v)}
      className="w-10"
    />
  );
  return (
    <div className="relative grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] grid-rows-[auto_auto_auto] items-center justify-items-center rounded-lg border border-dashed px-0.5 py-1">
      <span className="absolute top-1 left-2 text-2xs text-muted-foreground">Margin</span>
      <span className="col-start-2">{field("m", "t")}</span>
      <span className="row-start-2">{field("m", "l")}</span>
      <div className="relative row-start-2 grid w-full grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] grid-rows-[auto_auto_auto] items-center justify-items-center rounded-md border bg-muted/40 px-0.5 py-1">
        <span className="absolute top-1 left-2 text-2xs text-muted-foreground">Padding</span>
        <span className="col-start-2">{field("p", "t")}</span>
        <span className="row-start-2">{field("p", "l")}</span>
        <span className="row-start-2 truncate rounded-sm border bg-background px-1.5 py-0.5 text-2xs text-muted-foreground tabular-nums" title="Size">{size.w} × {size.h}</span>
        <span className="row-start-2">{field("p", "r")}</span>
        <span className="col-start-2 row-start-3">{field("p", "b")}</span>
      </div>
      <span className="row-start-2">{field("m", "r")}</span>
      <span className="col-start-2 row-start-3">{field("m", "b")}</span>
    </div>
  );
}
