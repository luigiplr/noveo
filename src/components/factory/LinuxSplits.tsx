// The Linux tab's splits: a window's panes as nested resizable panels, the slot each pane's
// content moves into, and the menu on a pane (split, zoom, clear, copy, paste, close).
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Terminal } from "@xterm/xterm";
import { watchLayout } from "@/ui/popout";
import type * as T from "@/ui/termLayout";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cn } from "@/ui/utils";
import { KEYS, TMUX, type Action } from "./linuxTmux";

/** A window's panes: groups of panels, nested; a leaf is the slot its content is moved into. */
export function SplitView({ node, narrow, focus, zoomed, host, onSizes }: {
  node: T.Node;
  narrow: boolean;
  focus: string | null;
  zoomed: string | null;
  host: (id: string) => HTMLDivElement;
  onSizes: (splitId: string, sizes: number[]) => void;
}) {
  if (node.kind === "leaf") return <Slot id={node.id} host={host(node.id)} focused={focus === node.id} claim={zoomed !== node.id} />;
  const orientation = narrow || node.dir === "col" ? "vertical" : "horizontal";
  const ids = node.children.map((c) => c.id);
  return (
    <ResizablePanelGroup
      // New children or a new direction: the group starts again from the saved sizes.
      key={`${node.id}:${orientation}:${ids.join(",")}`}
      orientation={orientation}
      defaultLayout={Object.fromEntries(ids.map((id, i) => [id, node.sizes[i]!]))}
      onLayoutChanged={(lay, meta) => {
        if (!meta.isUserInteraction) return;
        const req = meta.requestedLayout ?? lay;
        onSizes(node.id, ids.map((id) => req[id] ?? lay[id]!));
      }}
    >
      {node.children.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <ResizableHandle />}
          <ResizablePanel id={c.id} minSize={56} className="relative">
            <SplitView node={c} narrow={narrow} focus={focus} zoomed={zoomed} host={host} onSizes={onSizes} />
          </ResizablePanel>
        </Fragment>
      ))}
    </ResizablePanelGroup>
  );
}

/**
 * Where a pane shows: its host element is moved in here (`claim`). The focused pane's borders
 * are drawn in the accent colour on the sides it shares with other panes, as tmux does.
 */
export function Slot({ id, host, focused, claim }: { id: string; host: HTMLDivElement; focused: boolean; claim: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ l: false, r: false, t: false, b: false });
  useLayoutEffect(() => {
    if (claim && host.parentNode !== el.current) el.current!.prepend(host);
  });
  useEffect(() => {
    if (!focused) return;
    const me = el.current!;
    const measure = () => {
      const box = me.closest("[data-tab]")?.getBoundingClientRect();
      const r = me.getBoundingClientRect();
      if (!box || !r.width) return;
      const e = { l: r.left > box.left + 1, r: r.right < box.right - 1, t: r.top > box.top + 1, b: r.bottom < box.bottom - 1 };
      setEdges((p) => (p.l === e.l && p.r === e.r && p.t === e.t && p.b === e.b ? p : e));
    };
    measure();
    return watchLayout(me, measure);
  }, [focused]);
  return (
    <div ref={el} data-leaf={id} className="absolute inset-0">
      {focused && (
        <div
          className={cn(
            cn("pointer-events-none absolute inset-0 z-10", TMUX.border),
            edges.l && "border-l", edges.r && "border-r", edges.t && "border-t", edges.b && "border-b",
          )}
        />
      )}
    </div>
  );
}

/** One pane (a shell, the dev server's log or the boot log) with its context menu. */
export function PaneMenu({ view, zoomed, onFocus, term, act, children }: {
  view?: T.View;
  zoomed: boolean;
  onFocus: () => void;
  term: () => Terminal | undefined;
  act: (a: Action) => void;
  children: ReactNode;
}) {
  const [selection, setSelection] = useState(false);
  const clip = () => (term()?.element?.ownerDocument.defaultView ?? window).navigator.clipboard;
  return (
    <ContextMenu onOpenChange={(open) => { if (open) setSelection(!!term()?.hasSelection()); }}>
      <ContextMenuTrigger asChild>
        <div data-pane-body tabIndex={-1} className="absolute inset-0 outline-none" onFocusCapture={onFocus} onPointerDownCapture={onFocus}>
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-48" onCloseAutoFocus={(e) => { e.preventDefault(); term()?.focus(); }}>
        <Item keys={KEYS.right} onSelect={() => act("right")}>Split right</Item>
        <Item keys={KEYS.down} onSelect={() => act("down")}>Split down</Item>
        {view !== "dev" && <Item keys="" onSelect={() => act("dev")}>Show dev server</Item>}
        <Item keys="⌃B Z" onSelect={() => act("zoom")}>{zoomed ? "Unzoom" : "Zoom"}</Item>
        {view !== "boot" && (
          <>
            <ContextMenuSeparator />
            <Item keys={KEYS.copy} disabled={!selection} onSelect={() => { const s = term()?.getSelection(); if (s) void clip().writeText(s).catch(() => {}); }}>Copy</Item>
            {!view && <Item keys={KEYS.paste} onSelect={() => void clip().readText().then((s) => { if (s) term()?.paste(s); }, () => {})}>Paste</Item>}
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
