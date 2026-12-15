import { Toaster as Sonner, type ToasterProps } from "sonner"
import CircleAlert from "lucide-react/icons/circle-alert"
import CircleCheck from "lucide-react/icons/circle-check"
import Info from "lucide-react/icons/info"
import TriangleAlert from "lucide-react/icons/triangle-alert"
import X from "lucide-react/icons/x"
import { buttonVariants } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useTheme } from "@/ui/theme"
import { cn } from "@/ui/utils"

// shadcn/ui's Toaster on sonner. Local changes: it follows the app's own theme (not next-themes),
// and toasts are unstyled sonner drawn with our tokens and Button variants. A toast with a
// description becomes a card (icon tile, buttons under the text); the layout rules that classes
// can't express live in style.css under "Toasts".
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolved } = useTheme()
  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      position="bottom-right"
      offset={16}
      gap={8}
      visibleToasts={3}
      closeButton
      style={{ "--width": "360px", "--normal-bg": "var(--popover)", "--normal-bg-hover": "var(--accent)", "--normal-text": "var(--muted-foreground)", "--normal-border": "transparent", "--normal-border-hover": "transparent" } as React.CSSProperties}
      icons={{
        success: <CircleCheck />,
        error: <CircleAlert />,
        warning: <TriangleAlert />,
        info: <Info />,
        loading: <Spinner className="size-4 text-muted-foreground" />,
        close: <X className="size-3.5" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "toast flex w-(--width) items-center gap-2.5 rounded-lg border bg-popover px-3 py-2.5 font-sans text-popover-foreground shadow-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          content: "flex min-w-0 flex-1 flex-col gap-0.5",
          title: "text-ui leading-5 font-medium",
          description: "text-xs leading-relaxed text-muted-foreground",
          icon: "relative grid size-4 shrink-0 place-items-center text-foreground/80 [&_svg:not([class*='size-'])]:size-4",
          actionButton: cn(buttonVariants({ size: "sm" }), "h-7 px-3 text-xs"),
          cancelButton: cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"),
          closeButton: "absolute top-3 right-3 grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
          error: "[&_[data-icon]]:text-destructive",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
