// The composer's mode picker, next to the model: Build, Plan or Ask (src/ui/planMode.ts).
// ⌘. (Ctrl+. elsewhere) cycles through them while the composer has focus; /plan and /ask work too.
import { useEffect, useRef } from "react";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import Hammer from "lucide-react/icons/hammer";
import ListChecks from "lucide-react/icons/list-checks";
import MessagesSquare from "lucide-react/icons/messages-square";
import type { LucideIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { cycleChatMode, MODES, setChatMode, useChatMode, type ChatMode } from "@/ui/planMode";
import { cn } from "@/ui/utils";

export const MODE: Record<ChatMode, { label: string; hint: string; icon: LucideIcon; placeholder: string }> = {
  build: { label: "Build", hint: "Makes the changes", icon: Hammer, placeholder: "What should it build?" },
  plan: { label: "Plan", hint: "Plans first, changes nothing", icon: ListChecks, placeholder: "What should it plan?" },
  ask: { label: "Ask", hint: "Answers questions, changes nothing", icon: MessagesSquare, placeholder: "Ask about your project" },
};

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
const focusComposer = () => document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();

export function ModePicker() {
  const mode = useChatMode();
  const ref = useRef<HTMLButtonElement>(null);
  const { label, icon: Icon } = MODE[mode];

  // The shortcut, only from inside this composer (a page can have more than one).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "." || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const composer = ref.current?.closest("form");
      if (!composer || !(e.target instanceof Node) || !composer.contains(e.target)) return;
      e.preventDefault();
      cycleChatMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={ref}
          type="button"
          aria-label={`Mode: ${label}`}
          data-mode={mode}
          className={cn(
            "flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
            "data-[mode=plan]:bg-primary/10 data-[mode=plan]:text-primary data-[mode=plan]:hover:bg-primary/15",
            "data-[mode=ask]:bg-secondary data-[mode=ask]:text-secondary-foreground",
          )}
        >
          <Icon className="size-3.5" />
          {label}
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-72" onCloseAutoFocus={(e) => { e.preventDefault(); focusComposer(); }}>
        <DropdownMenuLabel className="flex items-center justify-between text-2xs font-normal text-muted-foreground">
          Mode <Kbd>{MOD}.</Kbd>
        </DropdownMenuLabel>
        {MODES.map((m) => {
          const { label, hint, icon: ItemIcon } = MODE[m];
          return (
            <DropdownMenuItem key={m} onSelect={() => setChatMode(m)} className="items-start gap-2.5 py-2">
              <ItemIcon className="mt-0.5 size-4 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-ui">{label}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </span>
              <Check className={cn("mt-0.5 size-3.5", m !== mode && "invisible")} />
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
