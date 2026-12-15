import { useEffect, useState } from "react";
import { relayHealthy, relayPaired } from "@/relay";

/** Whether the menu bar app is paired and running: null while checking. Asks only once the visitor has paired it (src/relay.ts). */
export function useRelayUp(): boolean | null {
  const [up, setUp] = useState<boolean | null>(null);
  useEffect(() => {
    let gone = false;
    void relayPaired().then(async (paired) => { const ok = paired && (await relayHealthy()); if (!gone) setUp(ok); });
    return () => { gone = true; };
  }, []);
  return up;
}
