// The AI provider page's parts: the account sign-ins, the grid of API-key providers, the chosen
// one, and its fields (base URL, headers, model) with the notes on what is wrong.
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, CircleAlert, Info, Plus, RotateCw, TriangleAlert, X } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { StatusDot } from "@/components/ui/status-dot";
import { Spinner } from "@/components/ui/spinner";
import { Tile, TileArrow } from "@/components/ui/tile";
import { ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { useTheme } from "@/ui/theme";
import { GROUPS, isConfigured, presetOf, PRESETS, type ModelSettings, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { signInProviders, type OAuthProvider } from "@/ui/oauth";
import { ProviderIcon } from "./ProviderIcon";
import type { TileGlow } from "./tileGlow";
import { useSignIn } from "@/ui/useSignIn";
import { shortLabel } from "./SettingsNav";

/** Account sign-ins above the dropdown, in registry order: the big labs first. */
export function QuickSignIn({ active, onChoose, onSignedIn }: { active: PresetId | null; onChoose: (id: string) => void; onSignedIn: (id: string) => void }) {
  const providers = signInProviders();
  const [, setTick] = useState(0);
  // The shared sign-in start (src/ui/useSignIn.ts): it lets go if the pop-up is closed unfinished.
  const { busy, failure, start, cancel } = useSignIn((p) => onSignedIn(p.id));
  useEffect(() => {
    const offs = providers.map((p) => p.onChange(() => setTick((t) => t + 1)));
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!providers.length) return null;

  // start() runs inside the click itself, so the browser lets its pop-up open.
  function signIn(p: OAuthProvider) {
    if (p.status().signedIn) return onSignedIn(p.id);
    // Copy-code sign-ins need the form below, and an unofficial one shows its notice first: both start there.
    if (p.flow === "paste" || p.warning) return onChoose(p.id);
    start(p);
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {providers.map((p) => {
          const st = p.status();
          const on = active === p.id;
          // The second line: who is signed in, else what it bills (the provider's note).
          const line = busy === p.id ? "Signing in…" : st.signedIn ? st.account ?? "Signed in" : p.note.replace(/\s*Unofficial\.?$/, "");
          return (
            <Tile
              key={p.id}
              onClick={() => signIn(p)}
              aria-busy={busy === p.id}
              aria-label={on ? `${p.label}: in use` : st.signedIn ? `Use ${p.label}` : `Sign in with ${p.label}`}
              title={line}
              selected={on}
            >
              <ItemMedia variant="icon"><svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden><path d={p.logo.path} /></svg></ItemMedia>
              <ItemContent className="min-w-0 gap-0.5">
                <ItemTitle className="w-full">
                  <span className="truncate">{p.label}</span>
                  {/* Quiet: the warning itself comes before every sign-in (OAuthWarningDialog). */}
                  {p.warning && <Badge variant="muted">Unofficial</Badge>}
                </ItemTitle>
                <ItemDescription className="truncate text-nowrap">{line}</ItemDescription>
              </ItemContent>
              {busy === p.id ? <Spinner className="text-muted-foreground" />
                : on ? <Check className="size-4 shrink-0 text-agent" />
                : st.signedIn ? <StatusDot tone="ok" label="Signed in" />
                : <TileArrow />}
            </Tile>
          );
        })}
      </div>
      {busy && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          Finish signing in in the window that opened.
          <Button size="inline" type="button" variant="link" className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground" onClick={cancel}>Cancel</Button>
        </p>
      )}
      {failure && <FieldError>{failure}</FieldError>}
    </div>
  );
}

/** Every key and self-hosted source as tiles, grouped, like the sign-in tiles: one click opens its form. */
export function ProviderGrid({ active, onChange }: { active: PresetId | null; onChange: (id: PresetId) => void }) {
  const groups = GROUPS.filter(([g]) => g !== "signin")
    .map(([g, title]) => [g, title, PRESETS.filter((p) => p.group === g && (p.available?.() ?? true))] as const)
    .filter(([, , list]) => list.length);
  const glow = useTileGlow();
  return (
    <div className="relative space-y-5" ref={glow.box} onPointerMove={glow.move} onPointerLeave={glow.leave} onFocus={glow.focus} onBlur={glow.leave}>
      <p className="text-ui leading-relaxed text-muted-foreground">Bring a key from any of these providers. It stays in this browser and is only sent to that provider.</p>
      {groups.map(([g, title, list]) => (
        <section key={g} className="space-y-2">
          <h3 className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">{g === "selfhosted" ? "Your own server" : title}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => {
              const on = p.id === active, saved = !on && isConfigured(p.id);
              const line = on ? "In use" : saved ? "Key saved" : p.note;
              return (
                <Tile
                  key={p.id} data-tile onClick={() => onChange(p.id)}
                  selected={on}
                >
                  <ItemMedia variant="icon"><ProviderIcon id={p.id} className="size-4" /></ItemMedia>
                  <ItemContent className="min-w-0 gap-0.5">
                    <ItemTitle className="w-full"><span className="truncate">{shortLabel(p.label)}</span></ItemTitle>
                    {line && <ItemDescription className="truncate text-nowrap">{line}</ItemDescription>}
                  </ItemContent>
                  {on ? <Check className="size-4 shrink-0 text-agent" />
                    : saved ? <StatusDot tone="ok" label="Key saved" />
                    : <TileArrow />}
                </Tile>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The tiles' hover (tileGlow.ts): made on the first pointer over the grid, none with reduced motion or no WebGL. */
function useTileGlow() {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<TileGlow | null | "loading">(null);
  const { resolved } = useTheme();
  useEffect(() => () => { if (scene.current && scene.current !== "loading") scene.current.dispose(); scene.current = null; }, [resolved]);
  const at = (el: EventTarget | null, x?: number, y?: number) => {
    const tile = (el as HTMLElement | null)?.closest?.("[data-tile]");
    const s = scene.current;
    if (s && s !== "loading") return s.hover(tile ? tile.getBoundingClientRect() : null, x, y);
    if (s === "loading" || !tile || !box.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    scene.current = "loading";
    const el2 = box.current;
    void import("./tileGlow").then(({ createTileGlow }) => {
      if (scene.current !== "loading") return;
      if (!el2.isConnected) { scene.current = null; return; }
      try {
        scene.current = createTileGlow(el2, { dark: resolved === "dark", color: getComputedStyle(document.documentElement).getPropertyValue("--agent").trim() });
        scene.current.hover(tile.getBoundingClientRect(), x, y);
      } catch (e) { console.warn("[tiles] no hover without WebGL", e); }
    });
  };
  return {
    box,
    move: (e: React.PointerEvent) => at(e.target, e.clientX, e.clientY),
    focus: (e: React.FocusEvent) => at(e.target),
    leave: () => { const s = scene.current; if (s && s !== "loading") s.hover(null); },
  };
}

/** The provider whose form shows below: what it is, where to get a key, and a way back to the list. */
export function ChosenProvider({ id, active, onChange }: { id: PresetId; active: PresetId | null; onChange: () => void }) {
  const p = presetOf(id);
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-surface/50 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-md border bg-background"><ProviderIcon id={id} className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium tracking-tight">{shortLabel(p.label)}</span>
          {id === active && <Badge variant="agent">In use</Badge>}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {p.note || (p.group === "key" ? "Paste a key below." : "Point it at your server below.")}
          {p.keyUrl && (
            <> <TextLink href={p.keyUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5">Get a key<ArrowUpRight className="size-3" /></TextLink></>
          )}
        </p>
      </div>
      <Button variant="ghost" size="sm" className="h-8 shrink-0" onClick={onChange}>Change</Button>
    </div>
  );
}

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
