// The preview pane's toolbar parts shared by every kind of project (App.tsx PreviewToolbar,
// wp/WordPressPane.tsx): one address field with reload inside it, and one window menu in place
// of separate maximize, pop out and full screen buttons.
import { useState, type ReactNode } from "react";
import Fullscreen from "lucide-react/icons/fullscreen";
import Maximize2 from "lucide-react/icons/maximize-2";
import Minimize2 from "lucide-react/icons/minimize-2";
import PictureInPicture2 from "lucide-react/icons/picture-in-picture-2";
import RotateCw from "lucide-react/icons/rotate-cw";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { pipSupported } from "@/ui/popout";
import { cn } from "@/ui/utils";

const fullscreen = (doc: Document) => void doc.getElementById("preview-pane")?.requestFullscreen?.();

/** The page's path, editable, with an optional prefix before it (WordPress's Site/Admin) and reload at its end. */
export function AddressField({ id, value, onGo, onReload, reloadLabel = "Reload", prefix, status, disabled }: {
  id: string;
  value: string;
  onGo: (path: string) => void;
  onReload: () => void;
  reloadLabel?: string;
  prefix?: ReactNode;
  /** While the preview starts: shown in the middle of the field, out of the way once it has focus. */
  status?: ReactNode;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  // A new value replaces the draft.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  return (
    <form
      className={cn("group/address relative flex h-7 min-w-0 flex-1 items-center gap-0.5 rounded-md border bg-background pr-0.5 transition-colors focus-within:border-ring", prefix ? "pl-0.5" : "pl-2.5", disabled && "pointer-events-none opacity-60")}
      onSubmit={(e) => { e.preventDefault(); onGo(draft.trim() || "/"); }}
    >
      {prefix}
      <label htmlFor={id} className="sr-only">Path</label>
      <input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => setDraft(value)}
        onKeyDown={(e) => { if (e.key === "Escape") { setDraft(value); e.currentTarget.blur(); } }}
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        className={cn("h-full min-w-0 flex-1 bg-transparent font-mono text-2xs text-foreground/80 outline-none", prefix && "px-1.5")}
      />
      {status && (
        <span role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center group-focus-within/address:hidden">
          {status}
        </span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="size-6 shrink-0 text-muted-foreground hover:text-foreground" aria-label={reloadLabel} onClick={onReload} disabled={disabled}>
            <RotateCw className="size-3.5" strokeWidth={1.75} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{reloadLabel}</TooltipContent>
      </Tooltip>
    </form>
  );
}

/** Maximize, pop out and (for the preview) full screen, behind one button. */
export function WindowMenu({ maxed, onMax, canPop, onPop, preview }: {
  maxed: boolean;
  onMax: () => void;
  canPop: boolean;
  onPop: (kind: "window" | "pip") => void;
  preview: boolean;
}) {
  const Icon = maxed ? Minimize2 : Maximize2;
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className={cn("size-7 shrink-0 hover:text-foreground", maxed ? "text-foreground" : "text-muted-foreground")} aria-label="Window">
              <Icon className="size-3.5" strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Window</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem className="gap-2 text-ui" onSelect={onMax}>
          <Icon className="size-3.5" /> {maxed ? "Restore pane" : "Maximize pane"}
          <DropdownMenuShortcut>⌘⇧F</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2 text-ui" disabled={!canPop} onSelect={() => onPop("window")}>
          <PictureInPicture2 className="size-3.5" /> Pop out
          <DropdownMenuShortcut>⌘⇧P</DropdownMenuShortcut>
        </DropdownMenuItem>
        {pipSupported() && (
          <DropdownMenuItem className="gap-2 text-ui" disabled={!canPop} onSelect={() => onPop("pip")}>
            <PictureInPicture2 className="size-3.5" /> Pop out, always on top
          </DropdownMenuItem>
        )}
        {preview && (
          <DropdownMenuItem className="gap-2 text-ui" onSelect={() => fullscreen(document)}>
            <Fullscreen className="size-3.5" /> Full screen
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Full screen on its own, for the preview's popped-out window, which has no window menu. */
export function FullscreenButton() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" onClick={(e) => fullscreen(e.currentTarget.ownerDocument)} aria-label="Full screen preview">
          <Fullscreen className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Full screen</TooltipContent>
    </Tooltip>
  );
}
