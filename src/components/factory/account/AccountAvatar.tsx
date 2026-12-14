import { cn } from "@/ui/utils";

/** The account's initial, on a tint: no picture is fetched from a provider. */
export function AccountAvatar({ name, email, className }: { name?: string; email?: string; className?: string }) {
  const letter = (name?.trim() || email || "?").slice(0, 1).toUpperCase();
  return <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-agent/15 text-xs font-semibold text-agent", className)}>{letter}</span>;
}
