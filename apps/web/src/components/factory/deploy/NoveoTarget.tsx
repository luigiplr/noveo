import { Button } from "@/components/ui/button";
import { signOut } from "@/account/signIn";
import { AccountAvatar } from "../account/AccountAvatar";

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
