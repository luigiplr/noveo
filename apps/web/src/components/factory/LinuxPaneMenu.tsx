// The menu on a terminal (right-click): split, zoom, copy, paste, clear, close.
import { useState, type ComponentProps, type ReactNode } from "react";
import type { Terminal } from "@xterm/xterm";
import type * as D from "@/ui/termDock";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu";
import { KEYS, type Action } from "./linuxTmux";

export function PaneMenu({ kind, zoomed, onFocus, term, act, children }: {
  kind: D.Kind;
  /** Whether its split fills the pane now. */
  zoomed: () => boolean;
  onFocus: () => void;
  term: () => Terminal | undefined;
  act: (a: Action) => void;
  children: ReactNode;
}) {
  const [state, setState] = useState({ selection: false, zoomed: false });
  const clip = () => (term()?.element?.ownerDocument.defaultView ?? window).navigator.clipboard;
  return (
    <ContextMenu onOpenChange={(open) => { if (open) setState({ selection: !!term()?.hasSelection(), zoomed: zoomed() }); }}>
      <ContextMenuTrigger asChild>
        <div data-pane-body tabIndex={-1} className="absolute inset-0 outline-none" onFocusCapture={onFocus} onPointerDownCapture={onFocus}>
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-48" onCloseAutoFocus={(e) => { e.preventDefault(); term()?.focus(); }}>
        <Item keys={KEYS.right} onSelect={() => act("right")}>Split right</Item>
        <Item keys={KEYS.down} onSelect={() => act("down")}>Split down</Item>
        {kind !== "dev" && <Item keys="" onSelect={() => act("dev")}>Show dev server</Item>}
        <Item keys="⌃B Z" onSelect={() => act("zoom")}>{state.zoomed ? "Unzoom" : "Zoom"}</Item>
        {kind !== "boot" && (
          <>
            <ContextMenuSeparator />
            <Item keys={KEYS.copy} disabled={!state.selection} onSelect={() => { const s = term()?.getSelection(); if (s) void clip().writeText(s).catch(() => {}); }}>Copy</Item>
            {kind === "shell" && <Item keys={KEYS.paste} onSelect={() => void clip().readText().then((s) => { if (s) term()?.paste(s); }, () => {})}>Paste</Item>}
            <Item keys={KEYS.clear} onSelect={() => act("clear")}>Clear</Item>
          </>
        )}
        <ContextMenuSeparator />
        <Item keys={KEYS.close} variant="destructive" onSelect={() => act("close")}>Close</Item>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function Item({ keys, children, ...props }: { keys: string; children: ReactNode } & ComponentProps<typeof ContextMenuItem>) {
  return (
    <ContextMenuItem className="py-1 text-ui" {...props}>
      {children}
      {keys && <ContextMenuShortcut>{keys}</ContextMenuShortcut>}
    </ContextMenuItem>
  );
}
