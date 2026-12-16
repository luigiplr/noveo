import { useState } from "react";
import CircleHelp from "lucide-react/icons/circle-question-mark";
import LogOut from "lucide-react/icons/log-out";
import PenLine from "lucide-react/icons/pen-line";
import UserRound from "lucide-react/icons/user-round";
import WalletCards from "lucide-react/icons/wallet-cards";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dollars, getCredits, type Credits } from "@/account/billing";
import { ACCOUNTS_LIVE, PRO_LIVE, useAccount } from "@/account/session";
import { signOut } from "@/account/signIn";
import { SignInCard } from "./SignInCard";
import { useCollab } from "@/collab/session";
import { colorFor } from "@/collab/identity";
import { openWelcome } from "../Welcome";
import { AccountAvatar, GuestAvatar } from "./AccountAvatar";
import { NameDialog } from "./NameDialog";
import { Badge } from "@/components/ui/badge";

const TRIGGER = "ml-1 grid size-8 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/**
 * The top bar's avatar and its menu, for everyone. Signed in: the account, credits (with PRO_LIVE) and sign out.
 * Not signed in (everything still works): the name you share under, and a one-click way to sign in.
 */
export function AccountMenu({ onOpen }: { onOpen: (page: "account" | "billing") => void }) {
  const user = useAccount((s) => s.user);
  const name = useCollab((s) => s.name);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [naming, setNaming] = useState(false);
  const help = <DropdownMenuItem onSelect={() => openWelcome()}><CircleHelp className="size-4 text-muted-foreground" /> Help and about</DropdownMenuItem>;

  if (!user) {
    const color = colorFor(name || "Guest");
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="You" className={TRIGGER}><GuestAvatar name={name} color={color} className="size-6.5" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent data-ph-mask align="end" className="w-80">
            <DropdownMenuLabel className="flex items-center gap-3 px-2 py-2.5 font-normal">
              <GuestAvatar name={name} color={color} className="size-9 text-ui" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui font-medium">{name || "Guest"}</span>
                <span className="block truncate text-xs text-muted-foreground">Not signed in</span>
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setNaming(true)}>
              <PenLine className="size-4 text-muted-foreground" /> Sharing name
              <span className="ml-auto max-w-28 truncate text-xs text-muted-foreground">{name || "Not set"}</span>
            </DropdownMenuItem>
            {help}
            {ACCOUNTS_LIVE && <SignInCard onMore={() => onOpen("account")} />}
          </DropdownMenuContent>
        </DropdownMenu>
        <NameDialog open={naming} onOpenChange={setNaming} initial={name ?? ""} />
      </>
    );
  }

  const total = credits ? credits.monthly + credits.topup : 0;
  return (
    <DropdownMenu onOpenChange={(open) => { if (open && PRO_LIVE) void getCredits().then(setCredits); }}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Account" className={TRIGGER}>
          <AccountAvatar name={user.name} email={user.email} className="size-6.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent data-ph-mask align="end" className="w-72">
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
        {help}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()} className="text-muted-foreground"><LogOut className="size-4" /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
