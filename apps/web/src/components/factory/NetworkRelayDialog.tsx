// Opens when the session tries to reach a site that refuses browser tabs and nothing can reach it
// instead (relay.ts announces it): why, in a sentence, and the two ways to connect, set up right
// here (NetworkWays.tsx). Once one works it says so, and the agent can try again.
import { lazy, Suspense, useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RELAY_EVENT, relayHealthy, relayPair } from "@/relay";
import { extensionPresent } from "@/extension";

// The two ways (NetworkWays.tsx, with its OS logos) load only when the dialog is about to open:
// it is in the app's first chunk, and most sessions never see it.
const loadWays = () => import("./NetworkWays");
const NetworkWays = lazy(() => loadWays().then((m) => ({ default: m.NetworkWays })));

export function NetworkRelayDialog({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [host, setHost] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const needed = async (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      // Already connected (the extension answers, or the paired Relay does): the request failed for
      // another reason (a blip, the site itself), so there is nothing to set up and no dialog. A
      // running Relay this browser hasn't paired with yet gets one try to pair before anything opens.
      const [ext, relay] = await Promise.all([extensionPresent().catch(() => false), relayHealthy().catch(() => false), loadWays().catch(() => null)]);
      if (ext || relay || await relayPair()) return;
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
      <DialogContent nested className="sm:max-w-[min(1040px,94vw)]">
        <DialogHeader>
          <DialogTitle>Connect your session to {host}</DialogTitle>
          <DialogDescription>
            Your app runs inside this browser tab, and {host} doesn't accept requests from browser tabs. Set up one of these to reach it.
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
        {ready && (
          <p role="status" className="flex items-center gap-2 rounded-lg bg-ok/10 px-3 py-2 text-ui text-ok animate-in fade-in duration-300">
            <Check className="size-4 shrink-0" /> Connected. Ask the agent to try again.
          </p>
        )}

        {host && <Suspense fallback={null}><NetworkWays compact wide onReady={() => setReady(true)} /></Suspense>}
        </DialogBody>

        <DialogFooter className="items-center">
          <Button variant="ghost" onClick={() => { setHost(null); onOpenSettings(); }}>Network settings</Button>
          <Button onClick={() => setHost(null)}>{ready ? "Done" : "Not now"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
