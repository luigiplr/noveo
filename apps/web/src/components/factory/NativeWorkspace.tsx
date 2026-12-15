import { useEffect, useState } from "react";
import FolderOpen from "lucide-react/icons/folder-open";
import ShieldCheck from "lucide-react/icons/shield-check";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { hostAuthorize, hostRevoke, hostStatus, type HostStatus } from "@/host";

/** Settings → Workspace: native access is requested in Relay's own dialogs, never here. */
export function NativeWorkspace() {
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void hostStatus().then((current) => { if (!gone) setStatus(current); }).catch((e) => { if (!gone) setError((e as Error).message); });
    return () => { gone = true; };
  }, []);

  async function choose() {
    setBusy(true);
    setError(null);
    try { setStatus(await hostAuthorize()); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true);
    setError(null);
    try {
      await hostRevoke();
      setStatus({ available: true, granted: false, workspace: null });
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  if (status && !status.available) {
    return <p className="w-full text-2xs text-muted-foreground">Update Relay to use a native workspace.</p>;
  }

  return (
    <div className="w-full space-y-2 rounded-lg border bg-background/70 p-3">
      <div className="flex items-start gap-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-agent/10 text-agent">
          {status?.granted ? <ShieldCheck className="size-3.5" /> : <FolderOpen className="size-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium">Native workspace</p>
            {status?.granted && <Badge variant="agent">Native-first</Badge>}
          </div>
          {status?.granted && status.workspace ? (
            <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground" title={status.workspace}>{status.workspace}</p>
          ) : (
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">Edit files and run builds in a folder on this computer.</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy || status === null} onClick={() => void choose()}>
          {busy ? <Spinner /> : <FolderOpen className="size-3" />}
          {status?.granted ? "Change workspace" : "Choose workspace"}
        </Button>
        {status?.granted && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" disabled={busy} onClick={() => void revoke()}>Revoke</Button>}
        {status === null && !busy && <Spinner className="text-muted-foreground" />}
      </div>
      {!status?.granted && <p className="text-2xs text-muted-foreground">Relay asks you to allow the folder before access starts.</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
