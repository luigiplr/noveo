// Settings → Computer: what Noveo does with this computer, in three sub-pages. Network is how the
// session reaches the internet, Workspace a folder the agent builds in, Phone pairing a phone.
// The last two go through the menu bar app (src/relay.ts).
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { NetworkSettings } from "./NetworkSettings";
import { PhoneSettings } from "./PhoneSettings";
import { WorkspaceSettings } from "./WorkspaceSettings";

export type ComputerTab = "network" | "workspace" | "phone";

const TABS: ReadonlyArray<{ value: ComputerTab; label: string }> = [
  { value: "network", label: "Network" },
  { value: "workspace", label: "Workspace" },
  { value: "phone", label: "Phone" },
];

export function ComputerSettings({ tab, onTab }: { tab: ComputerTab; onTab: (t: ComputerTab) => void }) {
  const toNetwork = () => onTab("network");
  return (
    <div className="space-y-4">
      <PageHeader title="Computer" description="Connect Noveo to this computer through the menu bar app or the browser extension." />
      <Segmented value={tab} onValueChange={onTab} options={TABS} aria-label="Computer" />
      {tab === "network" ? <NetworkSettings /> : tab === "workspace" ? <WorkspaceSettings onNetwork={toNetwork} /> : <PhoneSettings onNetwork={toNetwork} />}
    </div>
  );
}
