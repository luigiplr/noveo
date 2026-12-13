// In someone's session on their AI, the AI settings are theirs: shown, but not changed here.
import type { ReactNode } from "react";
import { onOwnersAi, useCollab } from "@/collab/session";

export function SetByOwner({ on, children }: { on: boolean; children: ReactNode }) {
  const locked = useCollab(onOwnersAi);
  const owner = useCollab((s) => s.owner?.name ?? "");
  const model = useCollab((s) => (s.ownerAi ? `${s.ownerAi.model} · ${s.ownerAi.provider}` : ""));
  if (!on || !locked) return <>{children}</>;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-muted/40 px-3.5 py-3 text-[13px]">
        <span className="font-medium">Set by {owner}</span>
        {model && <span className="text-muted-foreground"> · {model}</span>}
      </div>
      <fieldset disabled aria-disabled className="pointer-events-none opacity-55 select-none">{children}</fieldset>
    </div>
  );
}
