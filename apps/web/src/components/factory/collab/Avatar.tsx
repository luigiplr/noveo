import { cn } from "@/ui/utils";

/** Someone's round initial in their colour. */
export function Avatar({ name, color, size = 26, ring, className }: { name: string; color: string; size?: number; ring?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-black/80 shadow-[0_0_0_2px_var(--background)]", className)}
      style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.42), ...(ring ? { boxShadow: `0 0 0 2px var(--background), 0 0 0 3.5px ${color}` } : {}) }}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
