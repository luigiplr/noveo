import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Loader2, PlugZap, RefreshCw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RELAY_URL, relayHealthy, relayToken, saveRelayToken } from "@/relay";
import { setRelayUp } from "@/ui/settings";

const MAC = "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-macos.zip";
const WINDOWS = "https://github.com/luigiplr/noveo/releases/latest/download/noveo-relay-windows.exe";

/** Settings → Network: pair this browser with the Rust companion on the same computer. */
export function NetworkSettings() {
  const [token, setToken] = useState("");
  const [connected, setConnected] = useState(false);
  const [checking, setChecking] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    void relayToken().then(async (saved) => {
      setToken(saved);
      const up = saved ? await relayHealthy(saved) : false;
      setConnected(up);
      setRelayUp(up);
      setChecking(false);
    });
  }, []);

  async function connect() {
    setFailure(null);
    setChecking(true);
    const next = token.trim();
    if (!next) { setFailure("Paste the token shown in Noveo Relay."); setChecking(false); return; }
    const up = await relayHealthy(next);
    if (!up) { setFailure("Couldn't pair. Start Noveo Relay and check the token."); setConnected(false); setRelayUp(false); setChecking(false); return; }
    await saveRelayToken(next);
    setConnected(true);
    setRelayUp(true);
    setChecking(false);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-[15px] font-medium tracking-tight">Network</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">For sites that don't accept browser requests. Noveo Relay sends those requests from this computer, never through our servers.</p>
      </div>

      <div className="rounded-lg border p-3">
        <div className="flex items-center gap-2.5">
          <span className={`grid size-7 place-items-center rounded-full ${connected ? "bg-ok/15 text-ok" : "bg-muted text-muted-foreground"}`}>
            {connected ? <Check className="size-3.5" /> : <Unplug className="size-3.5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium">{connected ? "Relay connected" : "Relay not connected"}</p>
            <p className="truncate text-xs text-muted-foreground">{RELAY_URL}</p>
          </div>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Check Relay again" onClick={() => { setChecking(true); void relayHealthy(undefined, true).then((up) => { setConnected(up); setRelayUp(up); setChecking(false); }); }}>
            <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="relay-token" className="text-[13px]">Pairing token</Label>
        <div className="flex gap-2">
          <Input id="relay-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Shown in the Relay app" autoComplete="off" spellCheck={false} className="font-mono text-[12px]" />
          <Button disabled={checking} onClick={() => void connect()}>{checking ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />} Connect</Button>
        </div>
        {failure && <p className="text-xs text-destructive">{failure}</p>}
        <p className="text-xs text-muted-foreground">Your browser will ask to let Noveo reach apps on this device. That's only to talk to Noveo Relay. The token stays in this browser.</p>
      </div>

      <div className="space-y-2 border-t pt-4">
        <p className="text-xs font-medium">Get Noveo Relay</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><a href={MAC} target="_blank" rel="noopener">macOS <ArrowUpRight className="size-3.5" /></a></Button>
          <Button asChild variant="outline" size="sm"><a href={WINDOWS} target="_blank" rel="noopener">Windows <ArrowUpRight className="size-3.5" /></a></Button>
        </div>
      </div>
    </div>
  );
}
