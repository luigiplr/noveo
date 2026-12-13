// Settings → Network: how the session reaches the internet (NetworkWays.tsx).
import { NetworkWays } from "./NetworkWays";

export function NetworkSettings() {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-[15px] font-medium tracking-tight">Network</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Your session's Linux runs inside this tab, so it can only reach sites that accept browser tabs. Most do. For the rest, and for things like databases, connect it here.
        </p>
      </div>
      <NetworkWays />
    </div>
  );
}
