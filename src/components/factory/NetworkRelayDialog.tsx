import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Network } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RELAY_EVENT } from "@/relay";

const DOWNLOADS = {
  mac: "https://github.com/luigiplr/v0id/releases/latest/download/v0id-relay-macos.dmg",
  windows: "https://github.com/luigiplr/v0id/releases/latest/download/v0id-relay-windows.exe",
};

/** Appears when a CORS-blocked request needs the optional local companion. */
export function NetworkRelayDialog({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [host, setHost] = useState<string | null>(null);
  const windows = /Windows/i.test(navigator.userAgent);
  const primary = windows ? "windows" : "mac";

  useEffect(() => {
    const needed = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      let name = "This site";
      try { if (url) name = new URL(url).host; } catch {}
      setHost(name);
    };
    window.addEventListener(RELAY_EVENT, needed);
    return () => window.removeEventListener(RELAY_EVENT, needed);
  }, []);

  return (
    <Dialog open={!!host} onOpenChange={(open) => { if (!open) setHost(null); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] sm:max-w-md">
        <DialogHeader>
          <span className="grid size-10 place-items-center rounded-xl border bg-surface text-foreground"><Network className="size-5" /></span>
          <DialogTitle className="text-[17px]">Connect this computer</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            <strong className="font-medium text-foreground">{host}</strong> doesn't accept requests from browser tabs.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-[13px] leading-relaxed text-muted-foreground">
          <p><strong className="font-medium text-foreground">vøid Relay</strong> is a small menu-bar app that sends the request from your computer instead.</p>
          <p>It runs only on your machine. Nothing goes through our servers, and the app works only with v0id after you pair it.</p>
        </div>
        <div className="rounded-lg border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          Install it, copy its pairing token, then paste it in <strong className="font-medium text-foreground">Settings → Network</strong>.
        </div>
        <DialogFooter className="items-center">
          <Button variant="ghost" onClick={() => { setHost(null); onOpenSettings(); }}>Open Network Settings</Button>
          <Button asChild>
            <a href={DOWNLOADS[primary]} target="_blank" rel="noopener"><ArrowDownToLine className="size-4" /> Download for {windows ? "Windows" : "macOS"}<ArrowUpRight className="size-3.5" /></a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
