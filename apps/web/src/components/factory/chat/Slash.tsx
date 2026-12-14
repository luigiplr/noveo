// Slash commands in the Chat composer: "/" opens a menu (assistant-ui's trigger popover:
// type to filter, arrows, Enter or Tab), and /model and /project open pickers next to it.
import { createContext, useContext, useMemo, useState, type PropsWithChildren } from "react";
import { projectName } from "@/projectNames";
import { ComposerPrimitive, useAui, type TriggerAdapter, type TriggerItem } from "@assistant-ui/react";
import {
  Check, CircleHelp, ListChecks, MessagesSquare, Coins, History, MessageCircleQuestion, Eraser, FolderGit2, KeyRound, MessageSquarePlus, Plus, Sparkles, SquareSlash, Users, X, type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getState, newProject, newProjectCommand, openProject, requestClear, updateSettings, useFactory } from "@/ui/factory";
import { configFor, isConfigured, latestModels, modelLabel, presetOf, providerLabel, PRESETS, saveProviderConfig, type ModelSettings } from "@/ui/settings";
import { useModelList } from "@/ui/modelList";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { formatUsd } from "@/ui/prices";
import { setupOf } from "./Setup";
import { cn } from "@/ui/utils";
import { APERTURE_CLAUDE } from "../SettingsDialog";
import { chatMode, setChatMode } from "@/ui/planMode";
import { useRegisteredCommands, type CommandContext, type SlashCommand } from "./commands";
import { setHistoryOpen } from "@/ui/checkpoints";
import { onOwnersAi, useCollab, chooseOwnerAi } from "@/collab/session";
import { OwnersModel } from "../collab/ChatBits";
import { StatusDot } from "@/components/ui/status-dot";
import { Button } from "@/components/ui/button";

const BUILTIN: SlashCommand[] = [
  { id: "new", description: "New project", icon: MessageSquarePlus, run: () => void newProjectCommand() },
  { id: "clear", description: "Reset this project to the starter", icon: Eraser, run: () => requestClear() },
  { id: "btw", description: "Ask a side question", icon: MessageCircleQuestion, run: (c) => void setTimeout(() => { c.setText("/btw "); document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(); }, 0) },
  { id: "plan", description: "Plan before building", icon: ListChecks, run: () => { setChatMode(chatMode() === "plan" ? "build" : "plan"); focusComposer(); } },
  { id: "ask", description: "Ask without changing anything", icon: MessagesSquare, run: () => { setChatMode(chatMode() === "ask" ? "build" : "ask"); focusComposer(); } },
  { id: "model", description: "Switch model", icon: Sparkles, run: (c) => c.openPicker("model") },
  { id: "login", description: "Sign in or add a key", icon: KeyRound, run: (c) => c.openSettings() },
  { id: "project", description: "Switch project", icon: FolderGit2, run: (c) => c.openPicker("project") },
  { id: "cost", description: "Cost of this chat", icon: Coins, run: (c) => c.showCost() },
  { id: "history", description: "Show past versions", icon: History, run: () => setHistoryOpen(true) },
  { id: "help", description: "List commands", icon: CircleHelp, run: (c) => c.showHelp() },
];

type Slash = { picker: "model" | "project" | null; setPicker(p: "model" | "project" | null): void; help: boolean; setHelp(h: boolean): void; cost: boolean; setCost(c: boolean): void; commands: SlashCommand[] };
const SlashState = createContext<Slash | null>(null);
const useSlash = () => useContext(SlashState)!;

export function SlashProvider({ children }: PropsWithChildren) {
  const [picker, setPicker] = useState<"model" | "project" | null>(null);
  const [help, setHelp] = useState(false);
  const [cost, setCost] = useState(false);
  const extra = useRegisteredCommands();
  const commands = useMemo(() => [...BUILTIN, ...extra.filter((e) => !BUILTIN.some((b) => b.id === e.id))], [extra]);
  return <SlashState.Provider value={{ picker, setPicker, help, setHelp, cost, setCost, commands }}>{children}</SlashState.Provider>;
}

/** The menu "/" opens, above the composer. Must sit inside ComposerPrimitive.Root. */
export function SlashMenu({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { commands, setPicker, setHelp, setCost } = useSlash();
  const aui = useAui();
  const items = useMemo<TriggerItem[]>(
    () => commands.map((c) => ({ id: c.id, type: "command", label: `/${c.id}`, description: c.description })),
    [commands],
  );
  const adapter = useMemo<TriggerAdapter>(() => ({
    categories: () => [],
    categoryItems: () => [],
    search: (q: string) => {
      const l = q.toLowerCase().replace(/^\//, "");
      return items.filter((i) => i.id.startsWith(l)).concat(items.filter((i) => !i.id.startsWith(l) && (i.id.includes(l) || i.description!.toLowerCase().includes(l))));
    },
  }), [items]);
  const ctx: CommandContext = {
    openSettings: onOpenSettings,
    openPicker: (p) => setTimeout(() => setPicker(p), 0),
    showHelp: () => setHelp(true),
    showCost: () => setCost(true),
    setText: (t) => aui.composer.setText(t),
  };
  const icons = Object.fromEntries(commands.map((c) => [c.id, c.icon ?? SquareSlash])) as Record<string, LucideIcon>;
  return (
    <ComposerPrimitive.TriggerPopover
      char="/"
      adapter={adapter}
      className="absolute bottom-full left-0 z-50 mb-2 w-72 overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      <ComposerPrimitive.TriggerPopover.Action
        removeOnExecute
        onExecute={(item) => void commands.find((c) => c.id === item.id)?.run(ctx)}
      />
      <ComposerPrimitive.TriggerPopoverItems>
        {(found) => (
          <div role="presentation" className="flex flex-col">
            {found.map((item, index) => {
              const Icon = icons[item.id] ?? SquareSlash;
              return (
                <ComposerPrimitive.TriggerPopoverItem
                  key={item.id}
                  item={item}
                  index={index}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none data-[highlighted]:bg-accent"
                >
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-foreground">{item.label}</span>
                    <span className="block text-2xs leading-snug text-muted-foreground">{item.description}</span>
                  </span>
                </ComposerPrimitive.TriggerPopoverItem>
              );
            })}
            {found.length === 0 && <div className="px-2.5 py-1.5 text-xs text-muted-foreground">No match</div>}
          </div>
        )}
      </ComposerPrimitive.TriggerPopoverItems>
    </ComposerPrimitive.TriggerPopover>
  );
}

/**
 * The models a source offers: its own list (src/ui/modelList.ts, shared with Settings), or its
 * current and default model until that loads or when it can't. Aperture lists hundreds, so it keeps its Claude set.
 */
function useModels(source: ModelSettings): string[] {
  const fetched = useModelList(source, source.preset !== "aperture");
  return useMemo(() => {
    if (source.preset === "aperture") return [...new Set([source.model, ...APERTURE_CLAUDE.map(([, id]) => id)].filter(Boolean))];
    if (fetched?.length)
      return fetched.includes(source.model) || !source.model ? fetched : [source.model, ...fetched];
    return [...new Set([source.model, presetOf(source.preset).model].filter(Boolean))];
  }, [source.preset, source.model, fetched]);
}

/** Every source set up in this browser (signed in, or a key saved), the one in use first. */
function readySources(current: ModelSettings): ModelSettings[] {
  const others = PRESETS.filter((p) => p.id !== current.preset && (p.available?.() ?? true) && isConfigured(p.id)).map((p) => configFor(p.id));
  return current.unset ? others : [current, ...others];
}

const focusComposer = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(), 0);

/**
 * One source's models in the menu: the newest of each family, then (for the source in use) the
 * older ones. With several sources each is its own group, named for its provider.
 */
function SourceModels({ source, heading, withOlder, current, onChoose }: {
  source: ModelSettings; heading: string; withOlder: boolean; current: ModelSettings; onChoose: (source: ModelSettings, m: string) => void;
}) {
  const models = useModels(source);
  const { latest, older } = useMemo(() => latestModels(models), [models]);
  const label = presetOf(source.preset).label;
  const on = (m: string) => !current.unset && current.preset === source.preset && current.model === m;
  const row = (m: string, hint?: string) => (
    // Values are unique per source: two providers can list the same model id.
    <CommandItem key={m} value={`${source.preset} ${m}`} keywords={[modelLabel(m), m, label]} title={m} onSelect={() => onChoose(source, m)}>
      <span className="min-w-0 flex-1 truncate">{modelLabel(m)}</span>
      {hint && <span className="text-2xs text-muted-foreground">{hint}</span>}
      <Check className={cn("size-3.5", !on(m) && "invisible")} />
    </CommandItem>
  );
  return (
    <>
      <CommandGroup heading={heading}>{latest.map(({ id, hint }) => row(id, hint))}</CommandGroup>
      {withOlder && older.length > 0 && <CommandGroup heading={heading === "Models" ? "Older" : `Older ${label}`}>{older.map((m) => row(m))}</CommandGroup>}
    </>
  );
}

/**
 * The composer's model label and the place the model is chosen (also /model): every model the
 * provider lists, searchable (cmdk), newest first with older ones after; any typed id can be used.
 */
export function ModelPicker({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { picker, setPicker } = useSlash();
  const settings = useFactory((s) => s.settings);
  const [q, setQ] = useState("");
  const typed = q.trim();
  const open = picker === "model";
  // Read while the menu is open: sign-ins and saved keys change in Settings, which is closed by then.
  const sources = open ? readySources(settings) : [];
  const close = () => { setPicker(null); focusComposer(); };
  // A model from another source switches to that source, as Settings would.
  const choose = (source: ModelSettings, m: string) => {
    const cur = getState().settings;
    const next = source.preset === cur.preset && !cur.unset ? { ...cur, model: m } : { ...source, model: m, unset: false };
    updateSettings(next);
    if (next.preset !== cur.preset) saveProviderConfig(next);
    close();
  };
  const setup = setupOf(settings);
  // A string from the store, so the selector's result stays the same between renders.
  const total = useFactory((s) => {
    const costs = s.chat.flatMap((c) => (c.kind === "meta" && c.cost ? [c.cost] : []));
    return costs.length ? formatUsd({ usd: costs.reduce((n, c) => n + c.usd, 0), approx: costs.some((c) => c.approx), detail: "" }) : "";
  });
  // In someone's session on their AI: their model, which only they can change.
  const ownersAi = useCollab(onOwnersAi);
  const sharedBy = useCollab((s) => (s.role === "guest" && s.ownerAi?.sharing ? s.owner?.name ?? null : null));
  if (ownersAi) return <OwnersModel hasOwn={!setup} />;
  return (
    <Popover open={open} onOpenChange={(o) => { setPicker(o ? "model" : null); if (o) setQ(""); }}>
      <PopoverTrigger asChild>
        <button type="button" title={total ? `This chat so far: ${total}` : undefined} className="min-w-0 truncate rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent">
          {setup ? (
            <span className="flex items-center gap-1.5"><StatusDot tone="warn" />Choose a model</span>
          ) : (
            <>{modelLabel(settings.model)} · {providerLabel(settings)}</>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 p-0" onCloseAutoFocus={(e) => { e.preventDefault(); focusComposer(); }}>
        <Command>
          <CommandInput value={q} onValueChange={setQ} placeholder={sources.length > 1 ? "Search models" : `Search ${providerLabel(settings)} models`} className="text-ui" />
          <CommandList className="max-h-80">
            {typed && !settings.unset && (
              <CommandGroup>
                <CommandItem value={`__use ${typed}`} onSelect={() => choose(settings, typed)} className="font-mono text-xs">Use {typed}</CommandItem>
              </CommandGroup>
            )}
            {sources.map((source, i) => (
              <SourceModels key={source.preset} source={source} heading={sources.length > 1 ? presetOf(source.preset).label : "Models"} withOlder={i === 0} current={settings} onChoose={choose} />
            ))}
            <CommandEmpty>No match. Type the model's id to use it.</CommandEmpty>
            <CommandSeparator />
            <CommandGroup>
              {sharedBy && (
                <CommandItem value="__owners" onSelect={() => { chooseOwnerAi(true); close(); }}>
                  <Users className="size-3.5" /> Use {sharedBy}'s AI
                </CommandItem>
              )}
              <CommandItem value="__provider" onSelect={() => { setPicker(null); onOpenSettings(); }}>
                <KeyRound className="size-3.5" /> Change AI provider
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** /project: the projects on the guest's disk. Anchored at the composer's left edge. */
export function ProjectPicker() {
  const { picker, setPicker } = useSlash();
  const projects = useFactory((s) => s.projects);
  const current = useFactory((s) => s.projectId);
  return (
    <DropdownMenu open={picker === "project"} onOpenChange={(o) => setPicker(o ? "project" : null)}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute top-0 left-3 size-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64" onCloseAutoFocus={(e) => { e.preventDefault(); focusComposer(); }}>
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Projects</DropdownMenuLabel>
        {projects.map((p) => (
          <DropdownMenuItem key={p.id} disabled={p.elsewhere} onSelect={() => void openProject(p.id)}>
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.elsewhere && <span className="shrink-0 text-2xs text-muted-foreground">Open in another tab</span>}
            <Check className={cn("size-3.5", p.id !== current && "invisible")} />
          </DropdownMenuItem>
        ))}
        {projects.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Starting…</div>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void newProject(projectName(projects.map((p) => p.name)))}>
          <Plus className="size-3.5" /> New project
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** /help: the commands, above the composer until dismissed. */
export function SlashHelp() {
  const { help, setHelp, commands } = useSlash();
  if (!help) return null;
  return (
    <div className="mb-2 rounded-xl border bg-surface px-3.5 py-3 text-xs" role="region" aria-label="Slash commands">
      <div className="mb-1.5 flex items-center">
        <span className="font-medium">Commands</span>
        <Button type="button" variant="ghost" size="icon-xs" onClick={() => setHelp(false)} className="ml-auto size-4.5 rounded text-muted-foreground hover:text-foreground" aria-label="Close">
          <X className="size-3.5" />
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {commands.map((c) => (
          <div key={c.id} className="contents">
            <dt className="font-mono text-foreground">/{c.id}</dt>
            <dd className="text-muted-foreground">{c.description}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-muted-foreground">Shift+Enter for a new line. Paste or drop images.</p>
    </div>
  );
}

/** /cost: what this chat has cost, from each turn's tokens and the model's list price. */
export function SlashCost() {
  const { cost, setCost } = useSlash();
  const chat = useFactory((s) => s.chat);
  if (!cost) return null;
  const costs = chat.flatMap((c) => (c.kind === "meta" && c.cost ? [c.cost] : []));
  const turns = chat.filter((c) => c.kind === "user").length;
  const total = costs.reduce((n, c) => n + c.usd, 0);
  const approx = costs.some((c) => c.approx);
  return (
    <div className="mb-2 flex items-start rounded-xl border bg-surface px-3.5 py-2.5 text-xs" role="region" aria-label="Chat cost">
      <div>
        <span className="font-medium">{costs.length ? formatUsd({ usd: total, approx, detail: "" }) : "No cost yet"}</span>
        <span className="ml-2 text-muted-foreground">
          {costs.length ? `over ${costs.length} of ${turns} turn${turns === 1 ? "" : "s"}, at list prices` : "Turns on a model with a known price show their cost."}
        </span>
      </div>
      <Button type="button" variant="ghost" size="icon-xs" onClick={() => setCost(false)} className="ml-auto size-4.5 rounded text-muted-foreground hover:text-foreground" aria-label="Close">
        <X className="size-3.5" />
      </Button>
    </div>
  );
}
