// A key or token field: masked, monospace, with a show/hide button. Built on InputGroup, and so on
// our Input, which keeps password managers away from it.
import * as React from "react"
import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { cn } from "@/ui/utils"

function SecretInput({ className, noun = "key", ...props }: Omit<React.ComponentProps<"input">, "type"> & { noun?: string }) {
  const [show, setShow] = React.useState(false)
  return (
    <InputGroup data-slot="secret-input" className={className}>
      <InputGroupInput type={show ? "text" : "password"} spellCheck={false} className={cn("font-mono text-ui md:text-ui")} {...props} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton size="icon-xs" onClick={() => setShow((v) => !v)} aria-label={show ? `Hide ${noun}` : `Show ${noun}`}>
          {show ? <EyeOff /> : <Eye />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export { SecretInput }
