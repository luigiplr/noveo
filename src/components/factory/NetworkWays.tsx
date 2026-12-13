// The two ways Noveo reaches a site that blocks browser tabs, shown the same in Settings → Network
// and in the dialog a blocked request opens (NetworkRelayDialog): the Noveo Network browser
// extension (src/extension.ts) and the Noveo Relay app (src/relay.ts), side by side, each with its
// state and its setup in place. The points picture above them (networkScene.ts) shows the wall and
// the way each one goes around it, the one in use brightest; pointing at a card lights its way.
// net.ts tries the extension first, then the Relay.
import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Check, ChevronRight, Copy, Loader2, Monitor, PlugZap, Puzzle, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extensionPresent, extensionVersion } from "@/extension";
import { RELAY_URL, relayHealthy, relayToken, saveRelayToken } from "@/relay";
import { setRelayUp } from "@/ui/settings";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { NET_LAYOUT } from "./netLayout";

export const DOWNLOADS = {
  mac: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-macos.zip",
  windows: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-windows.exe",
  linux: "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-linux.AppImage",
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

type Way = "extension" | "relay";

/**
 * The picture and both cards. `compact`: one column and a shorter picture (the dialog).
 * `onReady`: a way has just been set up (the dialog says to try again).
 */
export function NetworkWays({ compact = false, onReady }: { compact?: boolean; onReady?: (way: Way) => void }) {
  const [ext, setExt] = useState<boolean | null>(null);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [hover, setHover] = useState<Way | null>(null);

  const findExtension = () => {
    setExt(null);
    void extensionPresent().then((found) => { setExt(found); if (found) onReady?.("extension"); });
  };
  useEffect(() => {
    setExt(null);
    void extensionPresent().then(setExt);
    void relayToken().then(async (saved) => {
      const up = saved ? await relayHealthy(saved) : false;
      setRelay(up);
      setRelayUp(up);
    });
  }, []);

  const using: Way | null = ext ? "extension" : relay ? "relay" : null;
  // How strongly each way runs: in use or pointed at, bright; set up but second, faint; not set up, a trace.
  const over = hover === "extension" || (!hover && using === "extension") ? 1 : hover ? 0.1 : ext ? 0.5 : 0.15;
  const under = hover === "relay" || (!hover && using === "relay") ? 1 : hover ? 0.1 : relay ? 0.45 : 0.15;
  const status = using === "extension" ? "Connected through the extension" : using === "relay" ? "Connected through the Relay app" : ext === null || relay === null ? "Checking" : "Browser limits only";

  return (
    <div className="min-w-0 space-y-3">
      <NetworkPicture open over={over} under={under} className={cn("overflow-hidden rounded-xl border bg-surface/40", compact ? "h-36" : "h-44")}>
        <span className={cn(
          "absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full border bg-background/80 px-2 py-0.5 text-[11px] font-medium backdrop-blur",
          using ? "text-foreground" : "text-muted-foreground",
        )} role="status">
          <span className={cn("size-1.5 rounded-full", using ? "bg-ok" : "bg-muted-foreground/50")} />{status}
        </span>
        <PictureLabel x={NET_LAYOUT.tabX} y={NET_LAYOUT.midY + 0.25}>Your session</PictureLabel>
        <PictureLabel x={NET_LAYOUT.siteX} y={NET_LAYOUT.midY + 0.25}>The internet</PictureLabel>
        <PictureLabel x={0.5} y={NET_LAYOUT.overY + 0.02} lit={over >= 0.5} above>Extension</PictureLabel>
        <PictureLabel x={0.62} y={NET_LAYOUT.underY - 0.06} lit={under >= 0.45}>Relay app</PictureLabel>
      </NetworkPicture>

      <div className={cn("grid gap-3", !compact && "sm:grid-cols-2")}>
        <ExtensionCard found={ext} inUse={using === "extension"} onCheck={findExtension} onHover={(on) => setHover(on ? "extension" : null)} />
        <RelayCard
          up={relay} inUse={using === "relay"} second={!!ext && !!relay} onHover={(on) => setHover(on ? "relay" : null)}
          onUp={(up) => { setRelay(up); setRelayUp(up); if (up) onReady?.("relay"); }}
        />
      </div>
      <p className="text-[11.5px] text-muted-foreground">Either one works, and you can have both. Nothing goes through our servers.</p>
    </div>
  );
}

/** A word over the picture, at a fraction of its size. */
function PictureLabel({ x, y, lit, above, children }: { x: number; y: number; lit?: boolean; above?: boolean; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute -translate-x-1/2 text-[11px] font-medium transition-colors duration-500", above && "-translate-y-full", lit ? "text-agent" : "text-muted-foreground")}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
    >
      {children}
    </span>
  );
}

function Card({ icon, title, badge, onHover, children }: { icon: React.ReactNode; title: string; badge: React.ReactNode; onHover: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <section
      onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) onHover(false); }}
      className="min-w-0 space-y-2.5 rounded-xl border p-3.5 transition-colors hover:border-foreground/20"
    >
      <div className="flex items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-foreground">{icon}</span>
        <p className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{title}</p>
        {badge}
      </div>
      {children}
    </section>
  );
}

function Badge({ tone, children }: { tone: "ok" | "muted" | "agent"; children: React.ReactNode }) {
  return (
    <span className={cn(
      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
      tone === "ok" ? "bg-ok/15 text-ok" : tone === "agent" ? "bg-agent/10 text-agent" : "bg-muted text-muted-foreground",
    )}>{children}</span>
  );
}

function ExtensionCard({ found, inUse, onCheck, onHover }: { found: boolean | null; inUse: boolean; onCheck: () => void; onHover: (on: boolean) => void }) {
  const [steps, setSteps] = useState(false);
  const firefox = /Firefox\//.test(navigator.userAgent);
  const badge = found === null ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : inUse ? <Badge tone="ok">In use</Badge> : found ? <Badge tone="agent">Installed</Badge> : <Badge tone="muted">Not installed</Badge>;
  return (
    <Card icon={<Puzzle className="size-3.5" />} title="Browser extension" badge={badge} onHover={onHover}>
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">Lets your session reach any website, from this browser. For Chrome, Edge, Brave, Arc and Firefox.</p>
      {found ? (
        <p className="text-xs text-muted-foreground">Noveo Network {extensionVersion() ?? ""} is on. Nothing else to do.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="h-8" onClick={() => setSteps((s) => !s)} aria-expanded={steps}>
              <ChevronRight className={cn("size-3.5 transition-transform", steps && "rotate-90")} /> Install
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={onCheck} disabled={found === null}>
              <RefreshCw className={cn("size-3.5", found === null && "animate-spin")} /> Check again
            </Button>
          </div>
          {steps ? <ManualInstall firefox={firefox} /> : <p className="text-[11.5px] text-muted-foreground">Not in the stores yet. Installing it by hand takes a minute.</p>}
        </>
      )}
    </Card>
  );
}

function RelayCard({ up, inUse, second, onUp, onHover }: { up: boolean | null; inUse: boolean; second: boolean; onUp: (up: boolean) => void; onHover: (on: boolean) => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const windows = /Windows/i.test(navigator.userAgent);
  const linux = /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
  useEffect(() => { void relayToken().then(setToken); }, []);

  async function connect() {
    setFailure(null);
    const next = token.trim();
    if (!next) { setFailure("Paste the token shown in the Relay app."); return; }
    setBusy(true);
    const ok = await relayHealthy(next);
    setBusy(false);
    if (!ok) { setFailure("Couldn't pair. Start the Relay app and check the token."); onUp(false); return; }
    await saveRelayToken(next);
    onUp(true);
  }
  async function check() { setBusy(true); const ok = await relayHealthy(undefined, true); setBusy(false); onUp(ok); }
  async function disconnect() { await saveRelayToken(""); setToken(""); onUp(false); }

  const badge = up === null ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : inUse ? <Badge tone="ok">In use</Badge> : up ? <Badge tone="agent">{second ? "Fallback" : "Connected"}</Badge> : <Badge tone="muted">Not connected</Badge>;
  return (
    <Card icon={<Monitor className="size-3.5" />} title="Relay app" badge={badge} onHover={onHover}>
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">Gives your session the full internet from this computer: any website, plus databases and other servers. A small app for Mac, Windows and Linux.</p>
      {up ? (
        <div className="space-y-2">
          <p className="truncate font-mono text-[11.5px] text-muted-foreground">{RELAY_URL}</p>
          <p className="text-[11.5px] text-muted-foreground">Linux uses it for everything from its next start.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-8" onClick={() => void check()} disabled={busy}>
              <RefreshCw className={cn("size-3.5", busy && "animate-spin")} /> Check again
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => void disconnect()}>Disconnect</Button>
          </div>
        </div>
      ) : (
        <ol className="space-y-3">
          <li className="space-y-1.5">
            <p className="text-xs font-medium"><span className="text-muted-foreground">1.</span> Get the app</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant={windows || linux ? "outline" : "default"} className="h-8"><a href={DOWNLOADS.mac} target="_blank" rel="noopener"><ArrowDownToLine className="size-3.5" /> macOS <ArrowUpRight className="size-3 opacity-60" /></a></Button>
              <Button asChild size="sm" variant={windows ? "default" : "outline"} className="h-8"><a href={DOWNLOADS.windows} target="_blank" rel="noopener"><ArrowDownToLine className="size-3.5" /> Windows <ArrowUpRight className="size-3 opacity-60" /></a></Button>
              <Button asChild size="sm" variant={linux ? "default" : "outline"} className="h-8"><a href={DOWNLOADS.linux} target="_blank" rel="noopener"><ArrowDownToLine className="size-3.5" /> Linux <ArrowUpRight className="size-3 opacity-60" /></a></Button>
            </div>
            {linux && <p className="text-[11.5px] text-muted-foreground">Make the AppImage executable, then open it.</p>}
          </li>
          <li className="space-y-1.5">
            <Label htmlFor="relay-token" className="text-xs font-medium"><span className="text-muted-foreground">2.</span> Paste its pairing token</Label>
            <div className="flex gap-2">
              <Input id="relay-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void connect(); }} placeholder="Shown in the app" autoComplete="off" spellCheck={false} className="h-8 min-w-0 font-mono text-[12px]" />
              <Button size="sm" className="h-8 shrink-0" disabled={busy} onClick={() => void connect()}>
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Connect
              </Button>
            </div>
            {failure && <p className="text-xs text-destructive">{failure}</p>}
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">Your browser will ask to let Noveo reach apps on this device. That's only for the Relay app. The token stays in this browser.</p>
          </li>
        </ol>
      )}
    </Card>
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

/**
 * The picture (networkScene.ts): loaded when it shows, gone when it goes. Nothing without WebGL.
 * `over`, `under`: how strongly each way runs; `connected`: the wall gone and every stream landing.
 */
export function NetworkPicture({ open, className, over = 1, under = 1, connected = false, children }: { open: boolean; className?: string; over?: number; under?: number; connected?: boolean; children?: React.ReactNode }) {
  const scene = useRef<import("./networkScene").NetworkScene | null>(null);
  const routes = useRef([over, under]);
  routes.current = [over, under];
  const through = useRef(connected);
  through.current = connected;
  useEffect(() => { scene.current?.setRoutes(over, under); }, [over, under]);
  useEffect(() => { scene.current?.setConnected(connected); }, [connected]);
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
          over: routes.current[0], under: routes.current[1], connected: through.current,
          still: matchMedia("(prefers-reduced-motion: reduce)").matches,
          dark: resolved === "dark",
          fg: v("--foreground"), accent: v("--agent"), danger: v("--destructive"),
        });
      } catch (e) { console.warn("[network] no picture without WebGL", e); }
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
