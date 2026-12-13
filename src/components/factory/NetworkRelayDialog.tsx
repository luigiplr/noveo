import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Check, ChevronRight, Copy, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RELAY_EVENT } from "@/relay";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";

export const DOWNLOADS = {
  mac: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-macos.zip",
  windows: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-windows.exe",
};
/** The extension's builds, served by the site itself (scripts/stage-assets.mjs packs them on each deploy). */
export const EXTENSION = { chrome: "/extension/noveo-network-chrome.zip", firefox: "/extension/noveo-network-firefox.zip" };
const SITE = "https://noveo.dev";

/** The one-line installer (apps/extension/install.sh), from this site; for Firefox it says so. */
export function installCommand(firefox: boolean) {
  const site = location.origin;
  const env = site === SITE ? "" : `NOVEO_SITE=${site} `;
  return `curl -fsSL ${site}/extension/install.sh | ${env}sh${firefox ? " -s -- firefox" : ""}`;
}
/** A prompt for the person's own coding agent (Claude Code, Codex...) to set the extension up with them. */
export function aiPrompt(firefox: boolean) {
  return [
    "Help me install the Noveo Network browser extension by hand (it isn't in the stores yet).",
    `1. Read this script, then run it: ${installCommand(firefox)}`,
    "   It downloads the extension, unpacks it under ~/.noveo/network-extension, copies the folder's path and opens my browser's extensions page.",
    firefox
      ? "2. Walk me through Load Temporary Add-on in about:debugging, picking the manifest.json it printed."
      : "2. Walk me through turning on Developer mode and choosing Load unpacked with the folder it printed.",
    "3. Then tell me to reload Noveo. Don't change anything else on my computer.",
  ].join("\n");
}

/**
 * Appears when a site blocks requests from the tab and nothing can make them instead: the two
 * ways through, the Noveo Network browser extension (coming to the stores; power users can install
 * it by hand now) or the Noveo Relay app.
 */
export function NetworkRelayDialog({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [host, setHost] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const windows = /Windows/i.test(navigator.userAgent);
  const firefox = /Firefox\//.test(navigator.userAgent);
  const primary = windows ? "windows" : "mac";

  useEffect(() => {
    const needed = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url;
      let name = "This site";
      try { if (url) name = new URL(url).host; } catch {}
      setHost(name);
      setManual(false);
    };
    window.addEventListener(RELAY_EVENT, needed);
    return () => window.removeEventListener(RELAY_EVENT, needed);
  }, []);

  return (
    <Dialog open={!!host} onOpenChange={(open) => { if (!open) setHost(null); }}>
      <DialogContent overlayClassName="z-[70]" className="z-[80] grid-cols-[minmax(0,1fr)] gap-5 overflow-hidden sm:max-w-md">
        <NetworkPicture open={!!host} className="-mx-6 -mt-6 h-36 border-b bg-surface/40 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]" />
        <DialogHeader>
          <DialogTitle className="text-[17px]">{host} blocks browser tabs</DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed">
            It doesn't accept requests from a web page. Noveo can make them from your own browser or computer instead. Nothing goes through our servers.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-2.5">
          <div className="min-w-0 rounded-xl border px-3.5 py-3">
            <div className="flex items-center gap-2">
              <p className="text-[13.5px] font-medium">Browser extension</p>
              <span className="rounded-full bg-agent/10 px-2 py-0.5 text-[11px] font-medium text-agent">Coming soon</span>
            </div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">Noveo Network, for Chrome, Edge, Firefox and Safari. One click from the store, soon.</p>
            <button
              type="button"
              onClick={() => setManual((m) => !m)}
              aria-expanded={manual}
              className="mt-2 flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
            >
              <ChevronRight className={cn("size-3 transition-transform", manual && "rotate-90")} /> For power users: install it by hand
            </button>
            {manual && <ManualInstall firefox={firefox} className="mt-2.5" />}
          </div>

          <div className="rounded-xl border px-3.5 py-3">
            <p className="text-[13.5px] font-medium">Noveo Relay</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
              A small menu-bar app for Mac and Windows that makes the request from your computer. Install it, then paste its pairing token in <strong className="font-medium text-foreground">Settings → Network</strong>.
            </p>
          </div>
        </div>

        <DialogFooter className="items-center">
          <Button variant="ghost" onClick={() => { setHost(null); onOpenSettings(); }}>Open Network Settings</Button>
          <Button asChild>
            <a href={DOWNLOADS[primary]} target="_blank" rel="noopener"><ArrowDownToLine className="size-4" /> Relay for {windows ? "Windows" : "macOS"}<ArrowUpRight className="size-3.5" /></a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Installing the extension by hand: the one-line installer, a prompt for a coding agent, or the download and its steps. */
export function ManualInstall({ firefox, className }: { firefox: boolean; className?: string }) {
  return (
    <div className={cn("space-y-2.5 animate-in fade-in slide-in-from-top-1 duration-200", className)}>
      <CopyLine label="In a terminal" text={installCommand(firefox)} />
      <CopyButton text={aiPrompt(firefox)} done="Copied: paste it to your coding agent">
        <Sparkles className="size-3.5" /> Set up with AI
      </CopyButton>
      <p className="text-[12px] text-muted-foreground">Or download it and add it yourself:</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant={firefox ? "outline" : "default"} className="h-8"><a href={EXTENSION.chrome} download><ArrowDownToLine className="size-3.5" /> Chrome, Edge, Brave, Arc</a></Button>
        <Button asChild size="sm" variant={firefox ? "default" : "outline"} className="h-8"><a href={EXTENSION.firefox} download><ArrowDownToLine className="size-3.5" /> Firefox</a></Button>
      </div>
      {firefox ? (
        <ol className="list-decimal space-y-0.5 pl-4 text-[12px] leading-relaxed text-muted-foreground">
          <li>Open <code className="font-mono text-foreground">about:debugging#/runtime/this-firefox</code>.</li>
          <li>Load Temporary Add-on, and pick the downloaded .zip. It stays until Firefox restarts.</li>
          <li>Reload Noveo.</li>
        </ol>
      ) : (
        <ol className="list-decimal space-y-0.5 pl-4 text-[12px] leading-relaxed text-muted-foreground">
          <li>Unzip the download.</li>
          <li>Open <code className="font-mono text-foreground">chrome://extensions</code> and turn on Developer mode.</li>
          <li>Load unpacked, and pick the unzipped folder.</li>
          <li>Reload Noveo.</li>
        </ol>
      )}
    </div>
  );
}

/** A command to copy, in a mono box with a copy button. */
export function CopyLine({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[12px] text-muted-foreground">{label}</p>
      <div className="flex items-center gap-1 rounded-lg border bg-surface py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-foreground" title={text}>{text}</code>
        <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label="Copy the command" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); })}>
          {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
        </Button>
      </div>
    </div>
  );
}

/** A button that copies `text`, and says `done` for a moment. */
export function CopyButton({ text, done, children }: { text: string; done: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button size="sm" variant="outline" className="h-8" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2400); })}>
      {copied ? <><Check className="size-3.5 text-ok" /> {done}</> : children}
    </Button>
  );
}

/** The picture (networkScene.ts): loaded when it shows, gone when it goes. Nothing without WebGL. `over`, `under`: how strongly each way runs. */
export function NetworkPicture({ open, className, over = 1, under = 1, children }: { open: boolean; className?: string; over?: number; under?: number; children?: React.ReactNode }) {
  const scene = useRef<import("./networkScene").NetworkScene | null>(null);
  const routes = useRef([over, under]);
  routes.current = [over, under];
  useEffect(() => { scene.current?.setRoutes(over, under); }, [over, under]);
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  useEffect(() => {
    if (!open || !box.current) return;
    let gone = false;
    const el = box.current;
    void import("./networkScene").then(({ createNetworkScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene.current = createNetworkScene(el, {
          over: routes.current[0], under: routes.current[1],
          still: matchMedia("(prefers-reduced-motion: reduce)").matches,
          dark: resolved === "dark",
          fg: v("--foreground"), accent: v("--agent"), danger: v("--destructive"),
        });
      } catch {} // no WebGL: the dialog reads the same without its picture
    });
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, [open, resolved]);
  return (
    <div className={cn("relative", className)}>
      <div ref={box} aria-hidden className="absolute inset-0" />
      {children}
    </div>
  );
}
