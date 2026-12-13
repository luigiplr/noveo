// Opens when the session tries to reach a site that refuses browser tabs and nothing can reach it
// instead (relay.ts announces it): why, in a sentence, and the two ways to connect, set up right
// here (NetworkWays.tsx). Once one works it says so, and the agent can try again.
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RELAY_EVENT } from "@/relay";
import { NetworkWays } from "./NetworkWays";

export function NetworkRelayDialog({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [host, setHost] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const needed = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      let name = "this site";
      try { if (url) name = new URL(url).host; } catch {}
      setHost(name);
      setReady(false);
    };
    window.addEventListener(RELAY_EVENT, needed);
    return () => window.removeEventListener(RELAY_EVENT, needed);
  }, []);

  return (
    <Dialog open={!!host} onOpenChange={(open) => { if (!open) setHost(null); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] max-h-[92vh] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-[17px]">Connect your session to {host}</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            Your app runs inside this browser tab, and {host} doesn't accept requests from browser tabs. Set up one of these to reach it.
          </DialogDescription>
        </DialogHeader>

        {ready && (
          <p role="status" className="flex items-center gap-2 rounded-lg bg-ok/10 px-3 py-2 text-[13px] text-ok animate-in fade-in duration-300">
            <Check className="size-4 shrink-0" /> Connected. Ask the agent to try again.
          </p>
        )}

        {host && <NetworkWays compact onReady={() => setReady(true)} />}

        <DialogFooter className="items-center">
          <Button variant="ghost" onClick={() => { setHost(null); onOpenSettings(); }}>Network settings</Button>
          <Button onClick={() => setHost(null)}>{ready ? "Done" : "Not now"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
