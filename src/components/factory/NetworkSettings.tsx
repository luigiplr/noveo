// Settings → Network: the two ways Noveo reaches a site that blocks browser tabs, the Noveo
// Network browser extension (src/extension.ts) and the Noveo Relay app (src/relay.ts), side by
// side, each with its state and how to set it up. The picture above (networkScene.ts) shows
// the wall and the way each one goes around it, the one in use brightest; pointing at a card
// lights its way. net.ts tries the extension first, then the Relay.
import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowUpRight, ChevronRight, Loader2, Monitor, PlugZap, Puzzle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extensionPresent, extensionVersion } from "@/extension";
import { RELAY_URL, relayHealthy, relayToken, saveRelayToken } from "@/relay";
import { setRelayUp } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { NET_LAYOUT } from "./netLayout";
import { DOWNLOADS, ManualInstall, NetworkPicture } from "./NetworkRelayDialog";

type Way = "extension" | "relay";

export function NetworkSettings() {
  const [ext, setExt] = useState<boolean | null>(null);
  const [relay, setRelay] = useState<boolean | null>(null);
  const [hover, setHover] = useState<Way | null>(null);

  const findExtension = () => { setExt(null); void extensionPresent().then(setExt); };
  useEffect(() => {
    findExtension();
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
  const status = using === "extension" ? "Using the extension" : using === "relay" ? "Using the Relay app" : ext === null || relay === null ? "Checking" : "Not set up";

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-[15px] font-medium tracking-tight">Network</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">Some sites refuse requests from a web page. Noveo can make them from your browser or your computer instead, never through our servers.</p>
      </div>

      <NetworkPicture open over={over} under={under} className="h-44 overflow-hidden rounded-xl border bg-surface/40">
        <span className={cn(
          "absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full border bg-background/80 px-2 py-0.5 text-[11px] font-medium backdrop-blur",
          using ? "text-foreground" : "text-muted-foreground",
        )}>
          <span className={cn("size-1.5 rounded-full", using ? "bg-ok" : "bg-muted-foreground/50")} />{status}
        </span>
        <PictureLabel x={NET_LAYOUT.tabX} y={NET_LAYOUT.midY + 0.25}>This tab</PictureLabel>
        <PictureLabel x={NET_LAYOUT.siteX} y={NET_LAYOUT.midY + 0.25}>The site</PictureLabel>
        <PictureLabel x={0.5} y={NET_LAYOUT.overY + 0.02} lit={over >= 0.5} above>Extension</PictureLabel>
        <PictureLabel x={0.62} y={NET_LAYOUT.underY - 0.06} lit={under >= 0.45}>Relay app</PictureLabel>
      </NetworkPicture>

      <div className="grid gap-3 sm:grid-cols-2">
        <ExtensionCard found={ext} inUse={using === "extension"} onCheck={findExtension} onHover={(on) => setHover(on ? "extension" : null)} />
        <RelayCard up={relay} inUse={using === "relay"} second={!!ext && !!relay} onUp={(up) => { setRelay(up); setRelayUp(up); }} onHover={(on) => setHover(on ? "relay" : null)} />
      </div>
      <p className="text-[11.5px] text-muted-foreground">With both set up, Noveo uses the extension and keeps the Relay app as a fallback.</p>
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
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">Makes the request from this browser. Chrome, Edge, Brave, Arc and Firefox.</p>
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
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">A small menu-bar app that makes the request from this computer. Mac and Windows.</p>
      {up ? (
        <div className="space-y-2">
          <p className="truncate font-mono text-[11.5px] text-muted-foreground">{RELAY_URL}</p>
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
              <Button asChild size="sm" variant={windows ? "outline" : "default"} className="h-8"><a href={DOWNLOADS.mac} target="_blank" rel="noopener"><ArrowDownToLine className="size-3.5" /> macOS <ArrowUpRight className="size-3 opacity-60" /></a></Button>
              <Button asChild size="sm" variant={windows ? "default" : "outline"} className="h-8"><a href={DOWNLOADS.windows} target="_blank" rel="noopener"><ArrowDownToLine className="size-3.5" /> Windows <ArrowUpRight className="size-3 opacity-60" /></a></Button>
            </div>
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
