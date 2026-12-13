import { lazy, Suspense, useEffect, useState } from "react";
import { Loader2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDeployRun } from "@/deploy/state";
import { cn } from "@/ui/utils";

// The dialog (and through it the deployers, three.js and the provider SDKs) loads on first
// open; hovering or focusing the button, or an idle moment after start, fetches it early.
const loadDialog = () => import("./DeployDialog");
const DeployDialog = lazy(() => loadDialog().then((m) => ({ default: m.DeployDialog })));
let prefetched = false;
const prefetch = () => { if (!prefetched) { prefetched = true; void loadDialog(); } };

/** The top bar's Deploy button. A running deploy shows on it. */
export function DeployButton() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const status = useDeployRun((s) => s.status);
  const phase = useDeployRun((s) => s.phase);
  useEffect(() => {
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = idle ? idle(prefetch, { timeout: 15_000 }) : window.setTimeout(prefetch, 8000);
    return () => { if (!idle) clearTimeout(t); };
  }, []);
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onPointerEnter={prefetch}
            onFocus={prefetch}
            onClick={() => { setMounted(true); setOpen(true); }}
            className={cn("h-7 gap-1.5 px-2 text-[13px] text-muted-foreground hover:text-foreground", status === "running" && "text-foreground")}
          >
            {status === "running" ? <Loader2 className="size-3.5 animate-spin text-agent" /> : <Rocket className="size-3.5" />}
            Deploy
            {status === "done" && <span className="size-1.5 rounded-full bg-ok" />}
            {status === "error" && <span className="size-1.5 rounded-full bg-destructive" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{status === "running" ? phase || "Deploying" : "Vercel or .zip"}</TooltipContent>
      </Tooltip>
      {mounted && (
        <Suspense fallback={null}>
          <DeployDialog open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
}
