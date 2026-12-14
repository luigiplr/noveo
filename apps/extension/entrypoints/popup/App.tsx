// The toolbar popup: whether Noveo Network is on, a switch to turn it off, what it has done, a newer
// version if there is one, and a way to open Noveo. Nothing else to set: it works only for Noveo's own pages.
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, Copy, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { settings, type Settings } from "@/lib/settings";
import { INSTALL_COMMAND, available, newer, onDisk, running } from "@/lib/updates";

export function App() {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    void settings.get().then(setS);
    return settings.watch(setS);
  }, []);
  if (!s) return null;
  return (
    <main className="space-y-4 p-4">
      <header className="flex items-center gap-2.5">
        <img src="/icon/48.png" alt="" className="size-7 rounded-md" />
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-medium">Noveo Network</h1>
          <p className="text-xs text-muted-foreground">{s.enabled ? "On" : "Off"}</p>
        </div>
        <Switch checked={s.enabled} onCheckedChange={(enabled) => void settings.set({ enabled })} aria-label="Noveo Network on" />
      </header>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {s.enabled
          ? "Noveo's connection to the web, straight from this browser. Only Noveo's pages can use it. It sends no cookies and stays off your local network."
          : "Off. Noveo connects through the tab alone, so some providers and sites won't answer it."}
      </p>
      <div className="rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">{s.requests}</span> request{s.requests === 1 ? "" : "s"} made for Noveo
      </div>
      <Update />
      <Button asChild size="sm" className="w-full">
        <a href="https://noveo.dev" target="_blank" rel="noopener">Open Noveo <ArrowUpRight /></a>
      </Button>
    </main>
  );
}

/** A newer version: already in the folder (reload into it), or published (run the installer again). */
function Update() {
  const [ready, setReady] = useState<string | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void onDisk().then((v) => setReady(v && newer(v, running()) ? v : null));
    void available().then(setOut);
  }, []);
  if (ready) {
    return (
      <div className="space-y-2 rounded-lg bg-surface px-3 py-2.5 text-xs">
        <p className="font-medium">Version {ready} is ready</p>
        <Button size="sm" variant="outline" className="w-full" onClick={() => browser.runtime.reload()}><RefreshCw /> Reload</Button>
      </div>
    );
  }
  if (!out) return null;
  const copy = () => void navigator.clipboard.writeText(INSTALL_COMMAND).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <div className="space-y-2 rounded-lg bg-surface px-3 py-2.5 text-xs">
      <p className="font-medium">Version {out} is out</p>
      <p className="text-muted-foreground">Run the installer again in a terminal. The extension reloads itself after.</p>
      <div className="flex items-center gap-1.5">
        <code className="min-w-0 flex-1 truncate rounded bg-background px-2 py-1 font-mono text-xs">{INSTALL_COMMAND}</code>
        <Button size="icon-sm" variant="ghost" className="shrink-0" onClick={copy} aria-label="Copy the command">{copied ? <Check /> : <Copy />}</Button>
      </div>
    </div>
  );
}
