// Settings → Network: how the session reaches the internet (NetworkWays.tsx).
import { NetworkWays } from "./NetworkWays";
import { Lead } from "./Lead";

export function NetworkSettings() {
  return (
    <div className="space-y-4">
      <Lead>Your session's Linux runs inside this tab, so it can only reach sites that accept browser tabs. Most do. For the rest, and for things like databases, connect it here.</Lead>
      <NetworkWays />
    </div>
  );
}
