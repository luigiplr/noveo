// shadcn/ui Skeleton (registry, shadcn@4.23.1). Local change: the app's shimmer (style.css), which
// sweeps a highlight over --muted and holds still under reduced motion, instead of animate-pulse.
import { cn } from "@/ui/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("shimmer rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }
