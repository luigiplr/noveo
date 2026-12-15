// Settings → Computer: what Noveo does with this computer, in four sub-pages. Network is how the
// session reaches the internet, Workspace a folder the agent builds in, Phone pairing a phone, and
// Agents letting an agent on this computer ask this tab to build. The last three go through the
// menu bar app (src/relay.ts).
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { NetworkSettings } from "./NetworkSettings";
import { LocalAgentsSettings } from "./LocalAgentsSettings";
import { PhoneSettings } from "./PhoneSettings";
import { WorkspaceSettings } from "./WorkspaceSettings";

export type ComputerTab = "network" | "workspace" | "phone" | "agents";

const TABS: ReadonlyArray<{ value: ComputerTab; label: string }> = [
  { value: "network", label: "Network" },
  { value: "workspace", label: "Workspace" },
  { value: "phone", label: "Phone" },
  { value: "agents", label: "Agents" },
];

export function ComputerSettings({ tab, onTab }: { tab: ComputerTab; onTab: (t: ComputerTab) => void }) {
  const toNetwork = () => onTab("network");
  return (
    <div className="space-y-4">
      <PageHeader title="Computer" description="Connect Noveo to this computer through the menu bar app or the browser extension." />
      <Segmented value={tab} onValueChange={onTab} options={TABS} aria-label="Computer" />
      {tab === "network" ? <NetworkSettings /> : tab === "workspace" ? <WorkspaceSettings onNetwork={toNetwork} /> : tab === "phone" ? <PhoneSettings onNetwork={toNetwork} /> : <LocalAgentsSettings onNetwork={toNetwork} />}
    </div>
  );
}
