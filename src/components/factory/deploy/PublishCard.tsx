// The card under the Publish button: the live link with Copy, Open and a QR code, when it was
// published, and Update. A running publish shows its steps; a failed one its reason.
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Settings2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cancelDeploy } from "@/deploy";
import { useDeployEnvNames } from "@/deploy/env";
import { envSummary } from "@/deploy/envVars";
import { ago } from "@/deploy/publishPlan";
import { useDeployRun } from "@/deploy/state";
import type { DeployRecord, ProviderId } from "@/deploy/types";
import { cn } from "@/ui/utils";
import { Logo } from "./Logo";

/** The link as a QR code, drawn by `qrcode` (loaded with the card). Black on white, so it scans in dark mode too. */
function Qr({ url }: { url: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode")
      .then((q) => q.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }))
      .then((s) => live && setSvg(s), () => live && setSvg(null));
    return () => { live = false; };
  }, [url]);
  return (
    <div
      role="img"
      aria-label="QR code for the link"
      className="size-24 shrink-0 overflow-hidden rounded-md border bg-white [&_svg]:size-full"
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      className="justify-start"
      onClick={() => void navigator.clipboard?.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}
    >
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      {done ? "Copied" : "Copy link"}
    </Button>
  );
}

/** Re-renders every half minute, for "Published 2 min ago". */
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function PublishCard({ provider, last, projectId, changed, linuxReady, onUpdate, onSettings }: {
  provider: ProviderId;
  last: DeployRecord;
  projectId: string;
  changed: boolean;
  linuxReady: boolean;
  onUpdate: () => void;
  onSettings: () => void;
}) {
  const now = useNow();
  const mine = useDeployRun((s) => s.projectId === projectId && s.provider === provider);
  const status = useDeployRun((s) => s.status);
  const phase = useDeployRun((s) => s.phase);
  const fraction = useDeployRun((s) => s.fraction);
  const error = useDeployRun((s) => s.error);
  const running = status === "running";
  const ownRun = mine && running;
  const failed = mine && status === "error";
  const url = last.url;
  const envLine = envSummary(useDeployEnvNames(projectId, status));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Logo provider={provider} className="size-3.5 text-muted-foreground" />
        <span className="text-[12px] text-muted-foreground">Live at</span>
        <span className="flex-1" />
        <Button size="icon-xs" variant="ghost" className="text-muted-foreground" aria-label="Publish settings" title="Publish settings" onClick={onSettings}>
          <Settings2 className="size-3.5" />
        </Button>
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="-mt-1.5 block truncate font-mono text-[13.5px] font-medium underline-offset-2 hover:underline">
        {url.replace(/^https:\/\//, "")}
      </a>

      <div className="flex gap-3">
        <Qr url={url} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <CopyLink url={url} />
          <Button asChild size="sm" variant="outline" className="justify-start">
            <a href={url} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open</a>
          </Button>
          <span className="mt-auto truncate text-[11.5px] text-muted-foreground">Published {ago(last.at, now)}</span>
        </div>
      </div>

      {ownRun ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[12.5px]">
            <Loader2 className="size-3.5 shrink-0 animate-spin text-agent" />
            <span className="min-w-0 flex-1 truncate">{phase || "Publishing"}</span>
            <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={cancelDeploy}>
              <Square className="size-2.5 fill-current" /> Stop
            </Button>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full bg-agent transition-[width] duration-300", fraction === null && "animate-pulse")}
              style={{ width: fraction === null ? "100%" : `${Math.max(4, Math.round(fraction * 100))}%`, opacity: fraction === null ? 0.5 : 1 }}
            />
          </div>
        </div>
      ) : failed && error ? (
        <div className="space-y-2">
          <p className="truncate text-[12.5px] text-destructive" title={error.message}>{error.message}</p>
          <div className="flex gap-1.5">
            <Button size="sm" className="flex-1" onClick={onUpdate} disabled={!linuxReady}>Try again</Button>
            <Button size="sm" variant="ghost" onClick={onSettings}>Details</Button>
          </div>
        </div>
      ) : (
        <Button size="sm" className="w-full" variant={changed ? "default" : "outline"} onClick={onUpdate} disabled={!changed || !linuxReady || running}>
          {!linuxReady && changed ? <><Loader2 className="size-3.5 animate-spin" /> Starting Linux…</> : running ? "Another publish is running" : changed ? "Update" : "Up to date"}
        </Button>
      )}
      {envLine && <p className="-mt-1 truncate text-[11.5px] text-muted-foreground" title={envLine}>{envLine}</p>}
    </div>
  );
}
