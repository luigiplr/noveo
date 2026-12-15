import UserRound from "lucide-react/icons/user-round";
import { cn } from "@/ui/utils";

/** The account's initial, on a tint: no picture is fetched from a provider. */
export function AccountAvatar({ name, email, className }: { name?: string; email?: string; className?: string }) {
  const letter = (name?.trim() || email || "?").slice(0, 1).toUpperCase();
  return <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-agent/15 text-xs font-semibold text-agent", className)}>{letter}</span>;
}

/**
 * Without an account: the name and colour you're shown by in shared sessions (collab/session.ts),
 * so you look the same in the top bar as to the people you share with. No name yet: a person.
 */
export function GuestAvatar({ name, color, className }: { name: string | null; color: string; className?: string }) {
  if (!name) {
    return (
      <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground ring-1 ring-border ring-inset", className)}>
        <UserRound className="size-[58%]" strokeWidth={2} />
      </span>
    );
  }
  return <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold text-black/80", className)} style={{ background: color }}>{name.slice(0, 1).toUpperCase()}</span>;
}
