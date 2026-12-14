// shadcn's dialog (Radix), with one layout for every dialog in the app, so none sets its own
// padding, widths or layers:
//   <DialogContent size nested>     sm 420 · md 480 · lg 560 px (or a className for more); nested
//                                   puts a dialog opened from another one above it
//     <DialogMedia>                 an optional full-bleed picture on top (a points scene)
//     <DialogHeader>                title and description, clear of the close button
//     <DialogBody>                  the content; it scrolls when the window is short
//     <DialogFooter>                the buttons, on a bordered bar
//
// Under 640 px every dialog is a bottom sheet instead: shadcn's drawer (vaul), dragged down or
// tapped outside to close. A dialog opened from inside a sheet stacks on it as a nested sheet,
// the one beneath stepping back. Callers don't choose: the same parts work in both.
import * as React from "react"
import { cn } from "@/ui/utils"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { Drawer as DrawerPrimitive } from "vaul"

import { Button } from "@/components/ui/button"

const PHONE = "(max-width: 639px)"
const subscribe = (on: () => void) => {
  const mq = matchMedia(PHONE)
  mq.addEventListener("change", on)
  return () => mq.removeEventListener("change", on)
}
/** Whether dialogs are sheets here: a phone-width window. */
function useSheet() {
  return React.useSyncExternalStore(subscribe, () => matchMedia(PHONE).matches, () => false)
}

/** Inside a sheet (so a dialog opened here stacks on it), and which primitives the parts use. */
const SheetContext = React.createContext(false)
const useInSheet = () => React.useContext(SheetContext)

function Dialog({
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const sheet = useSheet()
  const parentIsSheet = useInSheet()
  if (!sheet) return <DialogPrimitive.Root data-slot="dialog" {...props}>{children}</DialogPrimitive.Root>
  const Root = parentIsSheet ? DrawerPrimitive.NestedRoot : DrawerPrimitive.Root
  return (
    <SheetContext.Provider value>
      <Root {...(props as React.ComponentProps<typeof DrawerPrimitive.Root>)}>{children}</Root>
    </SheetContext.Provider>
  )
}

function DialogTrigger(props: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  const Trigger = useInSheet() ? DrawerPrimitive.Trigger : DialogPrimitive.Trigger
  return <Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal(props: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose(props: React.ComponentProps<typeof DialogPrimitive.Close>) {
  const Close = useInSheet() ? DrawerPrimitive.Close : DialogPrimitive.Close
  return <Close data-slot="dialog-close" {...props} />
}

const OVERLAY = "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay data-slot="dialog-overlay" className={cn(OVERLAY, className)} {...props} />
}

const SIZES = { sm: "sm:max-w-[420px]", md: "sm:max-w-[480px]", lg: "sm:max-w-[560px]" } as const

const CLOSE = "absolute top-4 right-4 z-10 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

function DialogContent({
  className,
  children,
  showCloseButton = true,
  size = "md",
  nested = false,
  overlayClassName,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  size?: keyof typeof SIZES
  /** Opened from another dialog (or over Settings): it and its overlay sit above that one. */
  nested?: boolean
  overlayClassName?: string
}) {
  if (useInSheet()) {
    return (
      <DrawerPrimitive.Portal data-slot="dialog-portal">
        <DrawerPrimitive.Overlay data-slot="dialog-overlay" className={cn("fixed inset-0 z-50 bg-black/50", nested && "z-[70]", overlayClassName)} />
        <DrawerPrimitive.Content
          data-slot="dialog-content"
          data-sheet=""
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl border-t bg-background outline-none",
            nested && "z-[80]",
            className
          )}
          {...props}
        >
          <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-foreground/15" />
          {children}
          {showCloseButton && (
            <DrawerPrimitive.Close data-slot="dialog-close" className={CLOSE}>
              <XIcon />
              <span className="sr-only">Close</span>
            </DrawerPrimitive.Close>
          )}
        </DrawerPrimitive.Content>
      </DrawerPrimitive.Portal>
    )
  }
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={cn(nested && "z-[70]", overlayClassName)} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-[50%] left-[50%] z-50 flex max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-xl border bg-background shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          SIZES[size],
          nested && "z-[80]",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" className={CLOSE}>
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

/** A full-bleed picture over the header (a points scene); it sets its own height. */
function DialogMedia({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-media" aria-hidden className={cn("relative shrink-0 overflow-hidden border-b bg-surface/40", className)} {...props} />
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex shrink-0 flex-col gap-1.5 px-6 pt-5 pr-12 pb-4 text-left", className)}
      {...props}
    />
  )
}

/** The dialog's content, between header and footer; it scrolls when the window is short. */
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-body" className={cn("min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-6 pb-5", className)} {...props} />
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // On a phone the sheet runs to the screen's edge: keep the buttons above the home bar.
        "flex shrink-0 flex-col-reverse gap-2 border-t px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogClose asChild>
          <Button variant="ghost">Close</Button>
        </DialogClose>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  const Title = useInSheet() ? DrawerPrimitive.Title : DialogPrimitive.Title
  return <Title data-slot="dialog-title" className={cn("text-title leading-snug font-medium tracking-tight", className)} {...props} />
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  const Description = useInSheet() ? DrawerPrimitive.Description : DialogPrimitive.Description
  return <Description data-slot="dialog-description" className={cn("text-ui leading-relaxed text-muted-foreground", className)} {...props} />
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogMedia,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
