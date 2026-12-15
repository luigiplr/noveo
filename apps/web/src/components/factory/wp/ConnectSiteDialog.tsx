import { useEffect, useRef, useState, type ReactNode } from "react";
import Check from "lucide-react/icons/check";
import Download from "lucide-react/icons/download";
import ExternalLink from "lucide-react/icons/external-link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/ui/utils";
import { findSite, normalizeAddress, pairSite, SiteError, type LinkedSite } from "@/wp/connect";
import { Spinner } from "@/components/ui/spinner";

type Stage = "address" | "plugin" | "approve" | "done";

const host = (site: string) => {
  try { return new URL(site).host; } catch { return site; }
};
const messageOf = (e: unknown) => (e instanceof SiteError ? e.message : "Something went wrong. Try again.");

/** Links a live WordPress site through the Noveo Connect plugin (src/wp/connect.ts). */
export function ConnectSiteDialog({ open, onOpenChange, onLinked }: { open: boolean; onOpenChange: (open: boolean) => void; onLinked: (site: LinkedSite) => void }) {
  const [address, setAddress] = useState("");
  const [site, setSite] = useState("");
  const [stage, setStage] = useState<Stage>("address");
  const [hadPlugin, setHadPlugin] = useState(false);
  const [busy, setBusy] = useState<"check" | "pair" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // A fresh start each time it opens; whatever was running stops when it closes.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setAddress(""); setSite(""); setStage("address"); setHadPlugin(false); setBusy(null); setError(null); }
  }
  useEffect(() => () => abort.current?.abort(), [open]);

  /** Looks for the plugin at `from` and moves to the step that fits. */
  async function check(from: string, stillMissing?: string): Promise<"found" | "missing" | "failed"> {
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setBusy("check"); setError(null);
    try {
      const found = await findSite(from, ctl.signal);
      setSite(found.site);
      setStage("approve");
      return "found";
    } catch (e) {
      if (ctl.signal.aborted) return "failed";
      if (e instanceof SiteError && e.code === "no-plugin") {
        setStage("plugin");
        if (stillMissing) setError(stillMissing);
        return "missing";
      }
      setError(messageOf(e));
      return "failed";
    } finally {
      if (!ctl.signal.aborted) setBusy(null);
    }
  }

  async function continueFromAddress() {
    let normal: string;
    try { normal = normalizeAddress(address); } catch (e) { setError(messageOf(e)); return; }
    setSite(normal);
    setHadPlugin((await check(normal)) === "found");
  }

  // pairSite opens its window first thing, so it runs straight from the click.
  function approve() {
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setBusy("pair"); setError(null);
    pairSite(site, { signal: ctl.signal }).then(
      (linked) => { setStage("done"); setBusy(null); onLinked(linked); },
      (e) => { if (abort.current === ctl) { setError(messageOf(e)); setBusy(null); } },
    );
  }


  const order: Stage[] = ["address", "plugin", "approve", "done"];
  const at = order.indexOf(stage);
  const state = (s: Stage) => (order.indexOf(s) < at ? "done" : s === stage ? "active" : "todo");

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) abort.current?.abort(); onOpenChange(o); }}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Link a WordPress site</DialogTitle>
          <DialogDescription>Copy your live site into Noveo and send plugin or theme changes back to it.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ol className="space-y-4">
            <Step n={1} title="Site address" state={state("address")} summary={site && <span className="truncate">{host(site)}</span>} onEdit={stage !== "address" && stage !== "done" && !busy ? () => { setStage("address"); setError(null); } : undefined}>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!busy && address.trim()) void continueFromAddress(); }}>
                <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="example.com" autoFocus inputMode="url" autoComplete="url" spellCheck={false} disabled={!!busy} aria-label="Site address" className="h-8 min-w-0 flex-1 text-ui" />
                <Button type="submit" size="sm" disabled={!!busy || !address.trim()}>
                  {busy === "check" && <Spinner />} Continue
                </Button>
              </form>
              {error && <ErrorLine>{error}</ErrorLine>}
            </Step>

            <Step n={2} title="Add the Noveo plugin" state={state("plugin")} summary={<span>{hadPlugin ? "Already added" : "Added"}</span>}>
              <p className="text-xs text-muted-foreground">Upload it on your site's Plugins page and activate it.</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href="/wp/noveo-connect.zip" download><Download className="size-3.5" /> Download plugin</a>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={`${site}/wp-admin/plugin-install.php?tab=upload`} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open plugin upload</a>
                </Button>
                <Button size="sm" disabled={!!busy} onClick={() => void check(site, "Still no plugin. Check that it's activated.")}>
                  {busy === "check" && <Spinner />} I've added it
                </Button>
              </div>
              {error && <ErrorLine>{error}</ErrorLine>}
            </Step>

            <Step n={3} title="Approve in WordPress" state={state("approve")}>
              {busy === "pair" ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Spinner />
                  <span className="flex-1">Waiting for you in WordPress…</span>
                  <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>Cancel</Button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">WordPress opens in a new window and asks you to allow this browser.</p>
                  <div>
                    <Button size="sm" onClick={approve}>{error ? "Try again" : "Open WordPress"}</Button>
                  </div>
                  {error && <ErrorLine>{error}</ErrorLine>}
                </>
              )}
            </Step>
          </ol>
          {stage === "done" && (
            <p className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-ui">
              <Check className="size-4 shrink-0" /> <span className="min-w-0 truncate"><span className="font-medium">{host(site)}</span> is linked.</span>
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <p className="text-xs text-muted-foreground sm:mr-auto">Nothing passes through Noveo.</p>
          <Button variant={stage === "done" ? "default" : "ghost"} onClick={() => onOpenChange(false)}>{stage === "done" ? "Close" : "Cancel"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Step({ n, title, state, summary, onEdit, children }: { n: number; title: string; state: "done" | "active" | "todo"; summary?: ReactNode; onEdit?: () => void; children: ReactNode }) {
  return (
    <li className="flex gap-3" aria-current={state === "active" ? "step" : undefined}>
      <span
        className={cn(
          "mt-px flex size-5 shrink-0 items-center justify-center rounded-full border text-2xs tabular-nums",
          state === "active" && "border-foreground bg-foreground text-background",
          state === "done" && "border-foreground text-foreground",
          state === "todo" && "text-muted-foreground",
        )}
      >
        {state === "done" ? <Check className="size-3" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex min-h-5 items-center gap-2 text-ui">
          <span className={cn("font-medium", state === "todo" && "text-muted-foreground")}>{title}</span>
          {state === "done" && summary && <span className="flex min-w-0 items-center text-xs text-muted-foreground">{summary}</span>}
          {onEdit && state === "done" && (
            <Button size="inline" type="button" variant="quiet" onClick={onEdit} className="ml-auto shrink-0">Change</Button>
          )}
        </div>
        {state === "active" && children}
      </div>
    </li>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-xs text-destructive">{children}</p>;
}
