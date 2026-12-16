// The account menu's way in, for someone not signed in: one click to GitHub or Google
// (each a popup, so it starts from the click), and the rest (email, passkey) in Settings.
// An account is only for Noveo's hosting (and Pro's credits); the card says so, and nothing else asks.
import { toast } from "sonner";
import ChevronRight from "lucide-react/icons/chevron-right";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { signInSocial } from "@/account/signIn";
import { PRO_LIVE } from "@/account/session";
import { Mark } from "../Mark";
import { BrandMark, MARK_PATHS } from "./SignInPanel";

const failed = (e: unknown) => { if ((e as Error).name !== "AbortError") toast.error((e as Error).message || "Sign-in didn't finish. Try again."); };

export function SignInCard({ onMore }: { onMore: () => void }) {
  return (
    <div className="relative m-1 mt-2 overflow-hidden rounded-lg border bg-gradient-to-b from-agent/10 to-transparent p-3">
      <div className="flex items-start gap-2.5">
        <Mark className="mt-0.5 size-5 shrink-0 text-foreground" color />
        <div className="min-w-0">
          <p className="text-ui font-medium">Sign in to Noveo</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{PRO_LIVE ? "For hosting and credits with Pro." : "For hosting on noveo.site."} Everything else works without an account.</p>
        </div>
      </div>
      <div className="mt-3 grid gap-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          {(["github", "google"] as const).map((p) => (
            <DropdownMenuItem key={p} asChild className="p-0 focus:bg-transparent">
              <Button variant="outline" className="h-8 bg-background/60" onClick={() => void signInSocial(p).catch(failed)}>
                <BrandMark path={MARK_PATHS[p]} /> {p === "github" ? "GitHub" : "Google"}
              </Button>
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuItem onSelect={onMore} className="justify-center gap-1 text-xs text-muted-foreground">
          Email or passkey <ChevronRight className="size-3" />
        </DropdownMenuItem>
      </div>
    </div>
  );
}
