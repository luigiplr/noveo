import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ago } from "@/deploy/publishPlan";
import type { DeployRecord } from "@/deploy/types";
import { signOut } from "@/account/signIn";
import { cn } from "@/ui/utils";
import { AccountAvatar } from "../account/AccountAvatar";
import { Mark } from "../Mark";
import { StatusDot } from "@/components/ui/status-dot";

/** Publish's first row: hosting on noveo.site (Pro). Your own accounts are the tiles below it. */
export function NoveoTarget({ on, disabled, host, last, linked, onChoose }: {
  on: boolean;
  disabled: boolean;
  host: string;
  last?: DeployRecord;
  linked: boolean;
  onChoose: () => void;
}) {
  return (
    <button type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={onChoose}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40",
        on ? "border-foreground/30 bg-accent/70" : "border-border/70 hover:bg-accent/40",
      )}
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background"><Mark className="size-4.5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-ui font-medium">Noveo</span>
        <span className="block truncate text-xs text-muted-foreground">{last ? `Live, ${ago(last.at)}` : "Hosted by us, with Pro"}</span>
      </span>
      {linked ? <RefreshCw aria-label="Kept in sync" className="size-3 shrink-0 text-ok" /> : last ? <StatusDot tone="ok" /> : null}
      <span className="hidden shrink-0 truncate font-mono text-2xs text-muted-foreground sm:block">{host}</span>
    </button>
  );
}

/** Signed in: who publishes, and a way to switch. */
export function NoveoAccountRow({ email, name }: { email: string; name: string }) {
  return (
    <div className="flex h-9 items-center gap-2.5 text-ui">
      <AccountAvatar name={name} email={email} />
      <span className="min-w-0 flex-1 truncate font-medium">{email}</span>
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => void signOut()}>Switch</Button>
    </div>
  );
}
