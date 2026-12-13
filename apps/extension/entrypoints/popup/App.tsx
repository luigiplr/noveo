// The toolbar popup: whether vøid Network is on, a switch to turn it off, what it has done, and a
// way to open vøid. Nothing else to set: it works only for vøid's own pages.
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { settings, type Settings } from "@/lib/settings";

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
          <h1 className="text-sm font-medium">vøid Network</h1>
          <p className="text-xs text-muted-foreground">{s.enabled ? "On" : "Off"}</p>
        </div>
        <Switch checked={s.enabled} onCheckedChange={(enabled) => void settings.set({ enabled })} aria-label="vøid Network on" />
      </header>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {s.enabled
          ? "vøid can reach sites that block browser tabs, from this browser. Only vøid's pages can use it, with no cookies and nothing on your local network."
          : "Off: sites that block browser tabs stay out of vøid's reach."}
      </p>
      <div className="rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">{s.requests}</span> request{s.requests === 1 ? "" : "s"} made for vøid
      </div>
      <Button asChild size="sm" className="w-full">
        <a href="https://xn--vid-0na.dev" target="_blank" rel="noopener">Open vøid <ArrowUpRight /></a>
      </Button>
    </main>
  );
}
