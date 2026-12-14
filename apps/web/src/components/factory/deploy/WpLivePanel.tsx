// Publish for a WordPress project: the linked live site and the plugin and theme folders to push
// to it (src/deploy/wordpress.ts). Without a link, a way to make one.
import { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { StatusDot } from "@/components/ui/status-dot";
import { Skeleton } from "@/components/ui/skeleton";

/** The project's plugin and theme folders, read from Linux once Publish opens. */
export function useCodeFolders(on: boolean): string[] | null {
  const [folders, setFolders] = useState<string[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void import("@/wp/actions").then((m) => m.codeFolders()).then((f) => live && setFolders(f), () => live && setFolders([]));
    return () => { live = false; };
  }, [on]);
  return folders;
}

export function WpLivePanel({ site, folders, pick, onPick }: { site: string | undefined; folders: string[] | null; pick: string[]; onPick: (p: string[]) => void }) {
  if (!site) {
    return (
      <div className="space-y-1 rounded-lg border px-3.5 py-3">
        <p className="text-ui font-medium">Link your live site</p>
        <p className="text-xs leading-relaxed text-muted-foreground">Install the Noveo Connect plugin on your WordPress site, then link it here. Nothing is sent until you push.</p>
      </div>
    );
  }
  const toggle = (f: string, on: boolean) => onPick(on ? [...pick, f] : pick.filter((x) => x !== f));
  return (
    <div className="space-y-2">
      <div className="flex h-8 items-center gap-2 text-ui">
        <StatusDot tone="ok" />
        <span className="min-w-0 truncate">{new URL(site).host}</span>
      </div>
      <div className="overflow-hidden rounded-lg border">
        {folders === null ? (
          <div className="space-y-2 p-3"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-1/3" /></div>
        ) : !folders.length ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">No plugin or theme folders yet.</p>
        ) : (
          folders.map((f) => (
            <label key={f} className="flex h-9 cursor-pointer items-center gap-2.5 border-t px-3 first:border-t-0 hover:bg-accent/40">
              <Checkbox checked={pick.includes(f)} onCheckedChange={(v) => toggle(f, v === true)} aria-label={f} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{f}</span>
            </label>
          ))
        )}
      </div>
      <p className="text-xs text-muted-foreground">Each folder replaces the live copy, which your site keeps first. Posts and settings stay as they are.</p>
    </div>
  );
}
