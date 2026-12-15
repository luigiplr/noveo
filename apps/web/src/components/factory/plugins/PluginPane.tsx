// A package's pane as a tab beside Preview, Terminal and Editor: its MCP App view, mounted the
// first time the tab shows (src/plugins/paneHost.ts) and kept while the package stays on. It gets
// the host's theme and Noveo's tokens, again whenever light or dark changes.
import { useEffect, useRef, useState } from "react";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { PluginPane as Pane } from "@/plugins/contributions";
import type { MountedPane } from "@/plugins/paneHost";
import { useTheme } from "@/ui/theme";

export function PluginPane({ pane, active }: { pane: Pane; active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const mounted = useRef<MountedPane | null>(null);
  const [seen, setSeen] = useState(active);
  const [state, setState] = useState<"starting" | "ready" | "error">("starting");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { resolved } = useTheme();
  const dark = resolved === "dark";
  // Read by the pane host whenever it asks, so a ref; kept current before the effects below run.
  const darkNow = useRef(dark);
  useEffect(() => { darkNow.current = dark; }, [dark]);

  if (active && !seen) setSeen(true);

  useEffect(() => {
    const el = host.current;
    if (!seen || !el) return;
    let live = true;
    setState("starting");
    void (async () => {
      try {
        const { mountPane, hostContext } = await import("@/plugins/paneHost");
        const m = await mountPane(pane.pkg, pane.resource, el, () => hostContext(darkNow.current, el));
        if (!live) { await m.close(); return; }
        mounted.current = m;
        setState("ready");
      } catch (e) {
        if (!live) return;
        setError((e as Error).message);
        setState("error");
      }
    })();
    return () => {
      live = false;
      void mounted.current?.close();
      mounted.current = null;
    };
  }, [seen, pane.pkg, pane.resource, attempt]);

  // Light, dark and the pane's size, as they change.
  useEffect(() => {
    const el = host.current;
    if (!el || state !== "ready") return;
    const send = () => void import("@/plugins/paneHost").then(({ hostContext }) => mounted.current?.setContext(hostContext(darkNow.current, el)));
    send();
    const ro = new ResizeObserver(send);
    ro.observe(el);
    return () => ro.disconnect();
  }, [dark, state]);

  return (
    <div className="relative size-full bg-background">
      <div ref={host} className="absolute inset-0" />
      {state === "starting" && (
        <div className="absolute inset-0 grid place-items-center">
          <span className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner /> Starting {pane.pkgLabel}</span>
        </div>
      )}
      {state === "error" && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div className="max-w-sm space-y-3 text-center">
            <p className="flex items-center justify-center gap-2 text-ui font-medium"><TriangleAlert className="size-4 text-warn-text" />{pane.title} didn't open</p>
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  );
}
