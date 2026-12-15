// Settings → Workspace: a folder on this computer the agent edits and builds in, through the menu bar app.
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Lead } from "./Lead";
import { NativeWorkspace } from "./NativeWorkspace";
import { useRelayUp } from "./useRelayUp";

export function WorkspaceSettings({ onNetwork }: { onNetwork: () => void }) {
  const up = useRelayUp();
  return (
    <div className="space-y-4">
      <Lead>Let the agent edit files and run builds in a folder on this computer, through the menu bar app.</Lead>
      {up === null ? (
        <Spinner className="size-4" />
      ) : up ? (
        <NativeWorkspace />
      ) : (
        <div className="flex items-center gap-3 rounded-xl border p-3.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">A workspace needs the menu bar app, connected to this computer.</p>
          <Button variant="outline" size="sm" onClick={onNetwork}>Set it up</Button>
        </div>
      )}
    </div>
  );
}
