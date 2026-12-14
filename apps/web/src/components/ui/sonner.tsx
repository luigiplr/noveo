import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useTheme } from "@/ui/theme"

// shadcn/ui's Toaster on sonner, following the app's own theme (not next-themes).
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolved } = useTheme()
  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      style={{ "--normal-bg": "var(--popover)", "--normal-text": "var(--popover-foreground)", "--normal-border": "var(--border)" } as React.CSSProperties}
      {...props}
    />
  )
}

export { Toaster }
