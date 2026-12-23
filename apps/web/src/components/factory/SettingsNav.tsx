// Settings' navigation: the rail of pages beside them, and the select that stands in for it under
// 640 px.
import { Tabs as TabsPrimitive } from "radix-ui";
import { StatusDot } from "@/components/ui/status-dot";
import { presetOf, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { ACCOUNTS_LIVE, PRO_LIVE } from "@/account/session";
import { ProviderIcon } from "./ProviderIcon";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

/** The rail's pages. Model holds every source (one dropdown, grouped); more accounts (deploy tokens) go in ACCOUNTS. */
export type Section = "model" | "general" | "agent" | "memory" | "linux" | "computer" | "backend" | "plugins" | "noveo" | "billing" | "github" | "figma";

const ACCOUNTS: Array<{ id: "noveo" | "billing" | "github" | "figma"; label: string }> = [...(ACCOUNTS_LIVE ? [{ id: "noveo" as const, label: "Noveo" }] : []), ...(PRO_LIVE ? [{ id: "billing" as const, label: "Plan and credits" }] : []), { id: "github", label: "GitHub" }, { id: "figma", label: "Figma" }];

export const shortLabel = (label: string) => label.replace("Tailscale ", "").replace("Vercel ", "");

/** The rail: Model, Appearance, then accounts. Radix Tabs (vertical) gives it ↑↓ and focus. */
export function Rail({ section, active, onSelect }: { section: Section; active: PresetId | null; onSelect: (s: Section) => void }) {
  return (
    <aside className="hidden w-56 shrink-0 flex-col border-r bg-surface sm:flex">
      <div className="px-4 pt-5 pb-3 text-ui font-medium">Settings</div>
      <TabsPrimitive.Root orientation="vertical" value={section} onValueChange={(v) => onSelect(v as Section)} activationMode="automatic">
        <TabsPrimitive.List aria-label="Settings" className="flex flex-col px-2 pb-3">
          <RailTab value="model" icon={active && active !== "custom" ? active : "ai"} label="AI providers" detail={active ? shortLabel(presetOf(active).label) : undefined} dot={!!active} />
          <RailTab value="general" icon="appearance" label="General" />
          <RailTab value="agent" icon="agent" label="Agent" />
          <RailTab value="memory" icon="memory" label="Memory" />
          <RailTab value="linux" icon="linux" label="Linux" />
          <RailTab value="computer" icon="computer" label="Computer" />
          <RailTab value="backend" icon="backend" label="Backend" />
          <RailTab value="plugins" icon="packages" label="Plugins" />
          <p className="mt-4 px-2 pb-1 text-2xs font-medium text-muted-foreground">Account</p>
          {ACCOUNTS.map((a) => <RailTab key={a.id} value={a.id} icon={a.id} label={a.label} />)}
        </TabsPrimitive.List>
      </TabsPrimitive.Root>
    </aside>
  );
}

function RailTab({ value, icon, label, detail, dot }: { value: Section; icon: string; label: string; detail?: string; dot?: boolean }) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-ui text-muted-foreground outline-none transition-colors",
        "hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
        "data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs dark:data-[state=active]:bg-accent",
      )}
    >
      <ProviderIcon id={icon} className="size-3.5" decorative />
      <span className="min-w-0 flex-1 truncate">
        {label}
        {detail && <span className="text-muted-foreground"> · {detail}</span>}
      </span>
      {dot && <StatusDot tone="ok" label="Active" />}
    </TabsPrimitive.Trigger>
  );
}

/** Under 640 px the rail is a select at the top. */
export function MobilePicker({ section, active, onSelect }: { section: Section; active: PresetId | null; onSelect: (s: Section) => void }) {
  return (
    <div className="flex items-center gap-2.5 border-b py-3 pr-12 pl-4 sm:hidden">
      <NativeSelect
        value={section}
        onChange={(e) => onSelect(e.target.value as Section)}
        wrapperClassName="min-w-0 flex-1"
        aria-label="Settings section"
      >
        <NativeSelectOption value="model">{active ? `AI providers · ${shortLabel(presetOf(active).label)}` : "AI providers"}</NativeSelectOption>
        <NativeSelectOption value="general">General</NativeSelectOption>
        <NativeSelectOption value="agent">Agent</NativeSelectOption>
        <NativeSelectOption value="memory">Memory</NativeSelectOption>
        <NativeSelectOption value="linux">Linux</NativeSelectOption>
        <NativeSelectOption value="computer">Computer</NativeSelectOption>
        <NativeSelectOption value="backend">Backend</NativeSelectOption>
        <NativeSelectOption value="plugins">Plugins</NativeSelectOption>
        {ACCOUNTS.map((a) => <NativeSelectOption key={a.id} value={a.id}>{a.label}</NativeSelectOption>)}
      </NativeSelect>
    </div>
  );
}
