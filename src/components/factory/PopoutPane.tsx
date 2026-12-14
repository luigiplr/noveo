// A pane that can live in its own window (src/ui/popout.ts does the moving). PopoutSlot
// renders its children once, into a host element that sits in the main layout or in the
// popup; the popup also gets a slim header with the pane's own tools and "Bring back".
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createHtmlPortalNode, InPortal, OutPortal } from "react-reverse-portal";
import { AppWindow, PictureInPicture2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  PANE_TITLES, afterMove, bringBack, dismissReopen, pipSupported, popOut, registerSlot, usePopouts, type PaneId,
} from "@/ui/popout";
import { PortalContainer } from "@/ui/portalContainer";

export function PopoutSlot({ id, hidden, className, chrome, windowOnly, children }: {
  id: PaneId;
  /** Lives only in its own window (DevTools): no place on the page, no header. */
  windowOnly?: boolean;
  hidden?: boolean;
  className?: string;
  /** Tools shown in the popup's header (the preview's toolbar, say). */
  chrome?: ReactNode;
  children: ReactNode;
}) {
  // react-reverse-portal renders the children once into this node; OutPortal places it on the
  // page or in the popup, so moving never remounts them.
  const [node] = useState(() => createHtmlPortalNode({ attributes: { class: "absolute inset-0", "data-popout-host": id } }));
  useLayoutEffect(() => registerSlot(id, node.element), [id, node]);
  const pops = usePopouts();
  const out = pops.has(id);
  const header = pops.header(id);
  const win = pops.win(id);
  const body = out ? win?.document.body ?? null : null;
  const popupBody = pops.body(id);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    afterMove(id);
  }, [id, out]);

  return (
    <>
      <InPortal node={node}><PortalContainer.Provider value={body}>{children}</PortalContainer.Provider></InPortal>
      {!windowOnly && (
        <div className={className} hidden={hidden}>
          {out ? <Placeholder id={id} /> : <OutPortal node={node} />}
        </div>
      )}
      {popupBody && createPortal(<OutPortal node={node} />, popupBody)}
      {header && !windowOnly && createPortal(
        <PortalContainer.Provider value={body}>
          <PopoutHeader id={id}>{chrome}</PopoutHeader>
        </PortalContainer.Provider>,
        header,
      )}
    </>
  );
}

function PopoutHeader({ id, children }: { id: PaneId; children?: ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 overflow-hidden border-b pr-2 pl-3">
      <span className="shrink-0 text-xs font-medium">{PANE_TITLES[id]}</span>
      {children ?? <span className="flex-1" />}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground hover:text-foreground" onClick={() => bringBack(id)} aria-label="Bring back">
            <Undo2 className="size-3.5" strokeWidth={1.75} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Bring back (⌘⇧P)</TooltipContent>
      </Tooltip>
    </div>
  );
}

/** What the main page shows where a popped pane was. */
function Placeholder({ id }: { id: PaneId }) {
  const pops = usePopouts();
  const pip = pops.kind(id) === "pip";
  return (
    <div className="absolute inset-0 grid place-items-center bg-background p-6" data-popout-placeholder={id}>
      <div className="text-center">
        <AppWindow className="mx-auto size-5 text-muted-foreground" strokeWidth={1.5} />
        <p className="mt-3 text-ui font-medium">{PANE_TITLES[id]} is in its own window</p>
        <div className="mt-3 flex justify-center gap-1.5">
          {!pip && <Button size="sm" variant="ghost" onClick={() => pops.win(id)?.focus()}>Show window</Button>}
          <Button size="sm" variant="outline" onClick={() => bringBack(id)}><Undo2 className="size-3.5" /> Bring back</Button>
        </div>
      </div>
    </div>
  );
}

/** The header button that pops the pane out (⌥-click: always on top, where Chrome allows it). */
export function PopoutButton({ id, onPop }: { id: PaneId | null; onPop?: (kind: "window" | "pip") => void }) {
  const pip = pipSupported();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
          disabled={!id}
          onClick={(e) => { if (!id) return; const kind = e.altKey ? "pip" : "window"; if (onPop) onPop(kind); else void popOut(id, kind); }}
          aria-label="Pop out"
        >
          <PictureInPicture2 className="size-3.5" strokeWidth={1.75} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Pop out (⌘⇧P){pip && <span className="block opacity-70">⌥-click keeps it on top</span>}
      </TooltipContent>
    </Tooltip>
  );
}

/** A thin strip in place of the right pane once all its tabs are in their own windows. */
export function PoppedStrip({ ids }: { ids: PaneId[] }) {
  return (
    <div className="flex w-9 shrink-0 flex-col items-center gap-1 border-l bg-surface/50 py-2">
      {ids.map((id) => (
        <Tooltip key={id}>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-foreground" onClick={() => bringBack(id)} aria-label={`Bring back ${PANE_TITLES[id]}`}>
              <Undo2 className="size-3.5" strokeWidth={1.75} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Bring back {PANE_TITLES[id]}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** After a reload: the panes that were in their own windows, one click each to reopen. */
export function ReopenHint() {
  const ids = usePopouts().reopen;
  if (!ids.length) return null;
  const names = ids.map((id) => PANE_TITLES[id]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-full border bg-popover/95 py-1.5 pr-1.5 pl-3.5 text-xs shadow-sm backdrop-blur animate-in fade-in slide-in-from-bottom-1">
      <span>{list} {ids.length === 1 ? "was" : "were"} in {ids.length === 1 ? "its own window" : "their own windows"}</span>
      <Button size="sm" variant="secondary" className="h-6 rounded-full px-2.5 text-xs" onClick={() => void popOut(ids[0])}>
        Reopen{ids.length > 1 ? ` ${PANE_TITLES[ids[0]]}` : ""}
      </Button>
      <Button variant="ghost" size="icon-xs" onClick={dismissReopen} className="size-5 rounded-full text-muted-foreground hover:text-foreground" aria-label="Dismiss"><X className="size-3" /></Button>
    </div>
  );
}

