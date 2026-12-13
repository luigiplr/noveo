// The "new version" toast (staleBuild.ts): Reload, close it for now, or stop showing it in this browser.
import { toast } from "sonner";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";

const QUIET = "factory.ui.updateToast";

/** The visitor chose "Don't show again". */
export const updatesQuiet = () => { try { return localStorage.getItem(QUIET) === "off"; } catch { return false; } };

export function showUpdateToast() {
  if (updatesQuiet()) return;
  toast.custom((id) => <UpdateToast onClose={() => toast.dismiss(id)} />, { id: "update", duration: Infinity });
}

function UpdateToast({ onClose }: { onClose: () => void }) {
  return (
    <div role="status" className="relative flex w-[356px] max-w-[calc(100vw-2rem)] gap-3 rounded-xl border bg-popover p-4 pr-10 text-popover-foreground shadow-lg">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background text-foreground/80">
        <RefreshCw className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium">A new version is out</p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">Reload when you're ready. Your work is saved.</p>
        <div className="mt-3 flex items-center gap-1.5">
          <Button size="sm" className="h-7 rounded-lg px-3 text-xs" onClick={() => location.reload()}>Reload</Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => { try { localStorage.setItem(QUIET, "off"); } catch {} onClose(); }}
          >
            Don't show again
          </Button>
        </div>
      </div>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="absolute top-3 right-3 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
