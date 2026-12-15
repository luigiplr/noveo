// shadcn/ui Spinner (registry, shadcn@4.23.1). Local change: the default size is size-3.5, the icon
// size in buttons and rows (DESIGN.md).
import Loader2Icon from "lucide-react/icons/loader-circle";
import { cn } from "@/ui/utils"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      role="status"
      aria-label="Loading"
      className={cn("size-3.5 shrink-0 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
