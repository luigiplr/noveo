import { useState } from "react";
import { LogOut, UserRound, WalletCards } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dollars, getCredits, type Credits } from "@/account/billing";
import { PRO_LIVE, useAccount } from "@/account/session";
import { signOut } from "@/account/signIn";
import { AccountAvatar } from "./AccountAvatar";
import { Badge } from "@/components/ui/badge";

/**
 * The top bar's account menu. It shows only once someone has signed in: a visitor without an
 * account sees nothing new in the top bar. Plan and credits show only while Pro is offered.
 */
export function AccountMenu({ onOpen }: { onOpen: (page: "account" | "billing") => void }) {
  const user = useAccount((s) => s.user);
  const [credits, setCredits] = useState<Credits | null>(null);
  if (!user) return null;
  const total = credits ? credits.monthly + credits.topup : 0;
  return (
    <DropdownMenu onOpenChange={(open) => { if (open && PRO_LIVE) void getCredits().then(setCredits); }}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Account" className="ml-1 grid size-8 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <AccountAvatar name={user.name} email={user.email} className="size-6.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
          <AccountAvatar name={user.name} email={user.email} className="size-8 text-ui" />
          <span className="min-w-0 flex-1">
            {user.name && <span className="block truncate text-ui font-medium">{user.name}</span>}
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
          {credits && <Badge variant="outline" className="text-muted-foreground">{credits.pro ? "Pro" : "Free"}</Badge>}
        </DropdownMenuLabel>
        {credits && (credits.pro || total > 0) && (
          <div className="mx-1 mb-1 space-y-2 rounded-md bg-muted/60 p-3">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-medium">Credits</span>
              <span><span className="font-semibold">{dollars(total)}</span><span className="text-muted-foreground"> left</span></span>
            </div>
            <div className="h-2 rounded-full bg-background">
              <div className="h-2 rounded-full bg-agent" style={{ width: `${Math.min(100, (total / Math.max(20_000_000, total)) * 100)}%` }} />
            </div>
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onOpen("account")}><UserRound className="size-4 text-muted-foreground" /> Account</DropdownMenuItem>
        {PRO_LIVE && <DropdownMenuItem onSelect={() => onOpen("billing")}><WalletCards className="size-4 text-muted-foreground" /> Plan and credits</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()} className="text-muted-foreground"><LogOut className="size-4" /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
