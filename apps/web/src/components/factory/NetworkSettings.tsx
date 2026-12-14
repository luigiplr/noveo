// Settings → Network: how the session reaches the internet (NetworkWays.tsx).
import { NetworkWays } from "./NetworkWays";
import { PageHeader } from "@/components/ui/page-header";

export function NetworkSettings() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Network"
        description="Your session's Linux runs inside this tab, so it can only reach sites that accept browser tabs. Most do. For the rest, and for things like databases, connect it here."
      />
      <NetworkWays />
    </div>
  );
}
