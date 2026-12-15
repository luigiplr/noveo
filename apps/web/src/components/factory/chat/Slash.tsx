// Slash commands in the Chat composer: "/" opens a menu (assistant-ui's trigger popover:
// type to filter, arrows, Enter or Tab), and /model and /project open pickers next to it.
import { createContext, useContext, useMemo, useState, type PropsWithChildren } from "react";
import { projectName } from "@/projectNames";
import { ComposerPrimitive, useAui, type TriggerAdapter, type TriggerItem } from "@assistant-ui/react";
import Check from "lucide-react/icons/check";
import CircleHelp from "lucide-react/icons/circle-question-mark";
import ListChecks from "lucide-react/icons/list-checks";
import MessagesSquare from "lucide-react/icons/messages-square";
import Coins from "lucide-react/icons/coins";
import History from "lucide-react/icons/rotate-ccw-clock";
import MessageCircleQuestion from "lucide-react/icons/message-circle-question-mark";
import Eraser from "lucide-react/icons/eraser";
import FolderGit2 from "lucide-react/icons/folder-git-2";
import KeyRound from "lucide-react/icons/key-round";
import MessageSquarePlus from "lucide-react/icons/message-square-plus";
import Plus from "lucide-react/icons/plus";
import Sparkles from "lucide-react/icons/sparkles";
import SquareSlash from "lucide-react/icons/square-slash";
import X from "lucide-react/icons/x";
import type { LucideIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { newProject, newProjectCommand, openProject, requestClear, useFactory } from "@/ui/factory";
import { ModelMenu } from "./ModelPicker";
import { formatUsd } from "@/ui/prices";
import { cn } from "@/ui/utils";
import { chatMode, setChatMode } from "@/ui/planMode";
import { useRegisteredCommands, type CommandContext, type SlashCommand } from "./commands";
import { setHistoryOpen } from "@/ui/checkpoints";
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

const focusComposer = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(), 0);

/** The composer's model label and menu (also /model): chat/ModelPicker.tsx. */
export function ModelPicker({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { picker, setPicker } = useSlash();
  return <ModelMenu open={picker === "model"} onOpenChange={(o) => setPicker(o ? "model" : null)} onOpenSettings={onOpenSettings} />;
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
