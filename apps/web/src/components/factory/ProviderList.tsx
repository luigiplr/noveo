// The AI providers page, as a list: every source connected in this browser (how it's connected,
// a problem on its row, which one new chats use), then the providers left to add, by lab
// (src/ui/providerCatalog.ts). A row opens its source's form in SettingsDialog; so does a tile.
import { useEffect, useRef, useState } from "react";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import KeyRound from "lucide-react/icons/key-round";
import LogIn from "lucide-react/icons/log-in";
import Server from "lucide-react/icons/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SectionTitle } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Tile } from "@/components/ui/tile";
import { ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { configFor, isConfigured, presetOf, PRESETS, problems, type PresetId } from "@/ui/settings";
import { knownModels } from "@/ui/modelList";
import { OAUTH_PROVIDERS, oauthOf } from "@/ui/oauth";
import { onAccountChange } from "@/ui/chatgpt";
import { brandOf, brandsOf, FEATURED, waysLabel, wayOf, type Brand, type Way } from "@/ui/providerCatalog";
import { cn } from "@/ui/utils";
import { useTheme } from "@/ui/theme";
import type { TileGlow } from "./tileGlow";
import { ProviderIcon } from "./ProviderIcon";
import { shortLabel } from "./SettingsNav";

export type WayFilter = "all" | Way;

const WAY_ICON = { signin: LogIn, key: KeyRound, server: Server } as const;
/** Tiles shown before "Show all". */
const FIRST_TILES = 6;

/** Re-renders when a sign-in or the ChatGPT account changes, so rows and tiles stay current. */
function useAccountsTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const offs = [...OAUTH_PROVIDERS.map((p) => p.onChange(bump)), onAccountChange(bump)];
    return () => offs.forEach((off) => { off(); });
  }, []);
}

const available = () => PRESETS.filter((p) => p.available?.() ?? true);
/** The lab's name: a sign-in that belongs to a lab goes by the lab's (OpenAI, not ChatGPT). */
const labelOf = (id: PresetId) => shortLabel((PRESETS.find((p) => p.id === brandOf(id)) ?? presetOf(id)).label);
const isUnofficial = (id: PresetId) => !!oauthOf(id)?.warning;

/** A source's second line: how it's connected, then what identifies it, then its models. */
function detailOf(id: PresetId): { way: Way; text: string; problem?: string } {
  const p = presetOf(id);
  const way = wayOf(p);
  const cfg = configFor(id);
  const n = knownModels(cfg)?.length;
  const models = n ? `${n} model${n === 1 ? "" : "s"}` : "";
  // A model to pick isn't a problem here: the chat's menu picks it.
  const problem = problems({ ...cfg, unset: false }).find((x) => x.level === "error" && x.field !== "model")?.text;
  let what = "";
  if (way === "signin") what = oauthOf(id)?.status().account ?? "";
  else if (way === "key") what = cfg.apiKey.trim() ? `…${cfg.apiKey.trim().slice(-4)}` : "";
  else { try { what = new URL(cfg.baseUrl).host; } catch {} }
  const how = way === "signin" ? `Signed in${p.label !== labelOf(id) ? ` with ${p.label}` : ""}` : way === "key" ? "API key" : "Your server";
  return { way, problem, text: [how, what, models].filter(Boolean).join(" · ") };
}

/** The page's list view. `onOpen` opens a source's form; `autoStart` begins its sign-in at once. */
export function ProviderList({ active, onOpen, onUse, filter, onFilter }: {
  active: PresetId | null;
  onOpen: (id: PresetId, autoStart?: boolean) => void;
  onUse: (id: PresetId) => void;
  filter: WayFilter;
  onFilter: (f: WayFilter) => void;
}) {
  useAccountsTick();
  const presets = available();
  const connected = presets.filter((p) => isConfigured(p.id)).map((p) => p.id);
  // By name, so picking one for new chats moves nothing.
  connected.sort((a, b) => labelOf(a).localeCompare(labelOf(b)) || a.localeCompare(b));

  // A lab is left to add while one of its ways isn't connected.
  const open = (b: Brand) => b.ways.filter((w) => !connected.includes(w.preset));
  const brands = brandsOf(presets).filter((b) => open(b).length).sort((a, b) => shortLabel(a.label).localeCompare(shortLabel(b.label)));
  const add = (b: Brand) => {
    const ways = open(b);
    const w = ways.find((x) => filter === "all" || x.way === filter) ?? ways[0]!;
    onOpen(w.preset, w.way === "signin");
  };

  if (!connected.length) return <FirstVisit brands={brands} onAdd={add} filter={filter} onFilter={onFilter} />;

  return (
    <div className="space-y-6">
      <Intro text="Connect as many as you like. All their models show in the chat." />
      <section className="space-y-2">
        {/* The same columns as a row's end: the radio's, then the arrow's. */}
        <div className="flex items-center gap-2 pr-2">
          <SectionTitle className="flex-1">Connected · {connected.length}</SectionTitle>
          <span className="w-20 shrink-0 text-center text-2xs font-medium whitespace-nowrap text-muted-foreground">New chats</span>
          <span className="size-7 shrink-0" aria-hidden />
        </div>
        <RadioGroup
          value={active ?? ""}
          onValueChange={(id) => onUse(id as PresetId)}
          aria-label="Provider for new chats"
          className="gap-0 divide-y rounded-lg border bg-surface/50"
        >
          {connected.map((id) => <ConnectedRow key={id} id={id} onOpen={() => onOpen(id)} />)}
        </RadioGroup>
      </section>
      {brands.length > 0 && <AddProviders title="Add a provider" brands={brands} onAdd={add} filter={filter} onFilter={onFilter} />}
    </div>
  );
}

function Intro({ text }: { text: string }) {
  return (
    <header className="space-y-1 pr-8">
      <h2 className="text-title font-medium tracking-tight">AI providers</h2>
      <p className="text-ui text-muted-foreground">{text}</p>
    </header>
  );
}

function Mark({ id, large }: { id: string; large?: boolean }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-lg border bg-background", large ? "size-10" : "size-9")}>
      <ProviderIcon id={id} className={large ? "size-5" : "size-4"} />
    </span>
  );
}

function ConnectedRow({ id, onOpen }: { id: PresetId; onOpen: () => void }) {
  const { way, text, problem } = detailOf(id);
  const Icon = WAY_ICON[way];
  const label = labelOf(id);
  return (
    <div className="flex min-h-14 items-center gap-2 pr-2 pl-3">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30">
        <Mark id={brandOf(id)} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center gap-2 text-ui font-medium">
            <span className="truncate">{label}</span>
            {isUnofficial(id) && <Badge variant="muted">Unofficial</Badge>}
          </span>
          <span className={cn("flex items-center gap-1.5 text-xs", problem ? "text-warn" : "text-muted-foreground")}>
            <Icon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{problem ?? text}</span>
          </span>
        </span>
      </button>
      {problem && <Button variant="outline" size="sm" className="h-7 shrink-0 text-xs" onClick={onOpen}>Fix</Button>}
      <span className="grid w-20 shrink-0 place-items-center">
        {/* Checked in the agent's color, as a selected tile is (DESIGN.md). */}
        <RadioGroupItem value={id} disabled={!!problem} aria-label={`Use ${label} for new chats`} className="data-[state=checked]:border-agent focus-visible:ring-agent/30 [&_svg]:fill-agent [&_svg]:text-agent" />
      </span>
      {/* The row's own button opens it too; this is a larger target for the pointer. */}
      <button type="button" tabIndex={-1} aria-hidden onClick={onOpen} className="grid size-7 shrink-0 place-items-center text-muted-foreground hover:text-foreground">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

function FilterTabs({ filter, onFilter }: { filter: WayFilter; onFilter: (f: WayFilter) => void }) {
  return (
    <Segmented
      size="sm"
      aria-label="How to connect"
      value={filter}
      onValueChange={onFilter}
      options={[
        { value: "all", label: "All" },
        { value: "signin", label: "Sign in" },
        { value: "key", label: "API key" },
        { value: "server", label: "Your server" },
      ]}
    />
  );
}

function BrandTile({ b, onAdd }: { b: Brand; onAdd: (b: Brand) => void }) {
  const unofficial = b.ways.some((w) => w.way === "signin" && isUnofficial(w.preset));
  return (
    <Tile data-tile onClick={() => onAdd(b)}>
      <ItemMedia variant="icon"><ProviderIcon id={b.id} className="size-4" /></ItemMedia>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle className="w-full"><span className="truncate">{shortLabel(b.label)}</span></ItemTitle>
        <ItemDescription className="truncate text-nowrap">
          {waysLabel(b.ways.map((w) => w.way))}{unofficial && b.ways.length === 1 ? " · Unofficial" : ""}
        </ItemDescription>
      </ItemContent>
    </Tile>
  );
}

function AddProviders({ title, brands, onAdd, filter, onFilter }: { title: string; brands: Brand[]; onAdd: (b: Brand) => void; filter: WayFilter; onFilter: (f: WayFilter) => void }) {
  const [all, setAll] = useState(false);
  const shown = brands.filter((b) => filter === "all" || b.ways.some((w) => w.way === filter));
  const list = all ? shown : shown.slice(0, FIRST_TILES);
  const glow = useTileGlow();
  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>{title}</SectionTitle>
        <FilterTabs filter={filter} onFilter={onFilter} />
      </div>
      <div className="relative grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" ref={glow.box} onPointerMove={glow.move} onPointerLeave={glow.leave} onFocus={glow.focus} onBlur={glow.leave}>
        {list.map((b) => <BrandTile key={b.id} b={b} onAdd={onAdd} />)}
      </div>
      {shown.length > list.length && (
        <Button variant="link" size="inline" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setAll(true)}>
          Show all {shown.length}
        </Button>
      )}
    </section>
  );
}

/** Nothing connected yet: the big labs first, then every provider. */
function FirstVisit({ brands, onAdd, filter, onFilter }: { brands: Brand[]; onAdd: (b: Brand) => void; filter: WayFilter; onFilter: (f: WayFilter) => void }) {
  const featured = FEATURED.map((id) => brands.find((b) => b.id === id)).filter((b): b is Brand => !!b);
  return (
    <div className="space-y-6">
      <Intro text="Connect one to start. Keys and sign-ins stay in this browser." />
      <section className="space-y-2.5">
        <SectionTitle>Start here</SectionTitle>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {featured.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onAdd(b)}
              className="flex flex-col items-start gap-3 rounded-lg border p-4 text-left transition-colors outline-none hover:border-foreground/25 hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/30"
            >
              <Mark id={b.id} />
              <span className="space-y-0.5">
                <span className="block text-ui font-medium">{shortLabel(b.label)}</span>
                <span className="block text-xs text-muted-foreground">{waysLabel(b.ways.map((w) => w.way))}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <AddProviders title="Every provider" brands={brands.filter((b) => !FEATURED.includes(b.id))} onAdd={onAdd} filter={filter} onFilter={onFilter} />
    </div>
  );
}

/** The top of a source's form: back to the list, the lab, how it's connected, and its other ways in. */
export function ProviderHeader({ id, active, onBack, onSwitch, onUse }: {
  id: PresetId;
  active: PresetId | null;
  onBack: () => void;
  onSwitch: (id: PresetId) => void;
  onUse: () => void;
}) {
  useAccountsTick();
  const brand = brandsOf(available()).find((b) => b.ways.some((w) => w.preset === id));
  const connected = isConfigured(id);
  const { text } = detailOf(id);
  const p = presetOf(id);
  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" className="-ml-2 h-8 gap-1 px-2 text-muted-foreground" onClick={onBack}>
        <ChevronLeft className="size-4" /> AI providers
      </Button>
      <div className="flex flex-wrap items-center gap-3 pr-8">
        <Mark id={brandOf(id)} large />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-title font-medium tracking-tight">{labelOf(id)}</h2>
            {isUnofficial(id) && <Badge variant="muted">Unofficial</Badge>}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {connected ? text : p.note || (p.group === "key" ? "Paste a key below." : p.group === "selfhosted" ? "Point it at your server below." : "Sign in below.")}
          </p>
        </div>
        {connected && (id === active
          ? <Badge variant="agent">In use</Badge>
          : <Button variant="outline" size="sm" onClick={onUse}>Use for new chats</Button>)}
      </div>
      {brand && brand.ways.length > 1 && (
        <Segmented
          size="sm"
          aria-label="How to connect"
          value={id}
          onValueChange={onSwitch}
          options={brand.ways.map((w) => ({
            value: w.preset,
            label: <>{w.way === "signin" ? <LogIn className="size-3.5" /> : <KeyRound className="size-3.5" />} {w.way === "signin" ? `Sign in${presetOf(w.preset).label !== brand.label ? ` with ${presetOf(w.preset).label}` : ""}` : "API key"}</>,
          }))}
        />
      )}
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
