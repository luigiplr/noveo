// The Linux tab's dockview parts (LinuxPane.tsx): a terminal's tab (its name, the dev server's
// state as a dot, a close button, renamed in place), each group's buttons (a new shell and a menu
// of the rest after the tabs, the splits on the right), and the sheet of every shortcut. Shortcuts
// are taught by tooltips and the menu; the tmux keys (Ctrl-b, then…) work for those who know them.
import { createContext, Fragment, use, useCallback, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import type { IDockviewHeaderActionsProps, IDockviewPanelHeaderProps } from "dockview-react";
import ChevronDown from "lucide-react/icons/chevron-down";
import Columns2 from "lucide-react/icons/columns-2";
import Eraser from "lucide-react/icons/eraser";
import Keyboard from "lucide-react/icons/keyboard";
import Plus from "lucide-react/icons/plus";
import RotateCw from "lucide-react/icons/rotate-cw";
import Rows2 from "lucide-react/icons/rows-2";
import X from "lucide-react/icons/x";
import { restartPreview, useFactory } from "@/ui/factory";
import type * as D from "@/ui/termDock";
import { HEALTH } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NO_AUTOFILL } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/ui/utils";
import { KEYS, type Action } from "./linuxTmux";

/** What the parts need from the pane. They render in dockview's portals, under its provider. */
export type Dock = {
  /** An action on a tab (`panelId`), or on the active one. */
  act: (a: Action, panelId?: string) => void;
  /** Goes to the dev server's or the boot log's tab, opening it again in `groupId` if it was closed. */
  openView: (view: D.View, groupId?: string) => void;
  renaming: string | null;
  rename: (panelId: string) => void;
  renamed: (panelId: string, title: string | null) => void;
  armed: boolean;
  lineMode: boolean;
  showKeys: () => void;
  /** Focus goes back to the active terminal. */
  done: () => void;
};
export const DockContext = createContext<Dock | null>(null);
const useDock = () => use(DockContext)!;

/** A panel's title, kept current. */
function useTitle(api: IDockviewPanelHeaderProps["api"]) {
  const subscribe = useCallback((cb: () => void) => { const d = api.onDidTitleChange(cb); return () => d.dispose(); }, [api]);
  return useSyncExternalStore(subscribe, () => api.title ?? "");
}

export function TermTab({ api, params }: IDockviewPanelHeaderProps<D.Params>) {
  const dock = useDock();
  const title = useTitle(api);
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const dev = params.kind === "dev";
  const h = HEALTH[health];
  if (dock.renaming === api.id) {
    return (
      <input
        {...NO_AUTOFILL}
        autoFocus
        defaultValue={title}
        aria-label="Tab name"
        maxLength={40}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => dock.renamed(api.id, e.currentTarget.value)}
        // The tab would start a drag or take the keys as its own.
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") { e.preventDefault(); dock.renamed(api.id, e.currentTarget.value); }
          else if (e.key === "Escape") { e.preventDefault(); dock.renamed(api.id, null); }
        }}
        className="mx-1 my-1 h-7 w-32 rounded-md border border-input bg-background px-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
    );
  }
  return (
    <div
      title="Double-click to rename"
      onDoubleClick={() => dock.rename(api.id)}
      className="flex h-full items-center gap-2 pr-1.5 pl-3 text-ui whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground [.dv-active-tab_&]:text-foreground"
    >
      {dev && <span className={cn("size-1.5 shrink-0 rounded-full", h.dot)} aria-hidden />}
      <span>{title}</span>
      {dev && <span className="sr-only">, {h.label}</span>}
      <button
        type="button"
        aria-label={`Close ${title}`}
        // A press on the button isn't the start of a tab drag.
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); api.close(); }}
        className="grid size-5 place-items-center rounded text-muted-foreground opacity-0 outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 [.dv-active-tab_&]:opacity-100 [.dv-tab:hover_&]:opacity-100 [&_svg]:size-3"
      >
        <X />
      </button>
    </div>
  );
}

/** After a group's tabs: a new shell, and the menu of the rest. */
export function GroupActions({ group, containerApi }: IDockviewHeaderActionsProps) {
  const dock = useDock();
  const run = (a: Action) => () => dock.act(a, group.activePanel?.id);
  return (
    <div className="flex h-full items-center pl-0.5">
      <BarButton label="New shell" keys={KEYS.add} onClick={run("add")}><Plus /></BarButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label="More" className="h-7 w-5 text-muted-foreground hover:text-foreground"><ChevronDown className="size-3.5" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56" onCloseAutoFocus={(e) => { e.preventDefault(); dock.done(); }}>
          <MoreItems group={group} containerApi={containerApi} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** The menu's items, rendered as it opens, so what's open across every group is current. */
function MoreItems({ group, containerApi }: Pick<IDockviewHeaderActionsProps, "group" | "containerApi">) {
  const dock = useDock();
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const run = (a: Action) => () => dock.act(a, group.activePanel?.id);
  const has = (view: D.View) => containerApi.panels.some((p) => (p.params as D.Params | undefined)?.kind === view);
  return (
    <>
      <Item icon={<Plus />} keys={KEYS.add} onSelect={run("add")}>New shell</Item>
      <Item icon={<Columns2 />} keys={KEYS.right} onSelect={run("right")}>Split right</Item>
      <Item icon={<Rows2 />} keys={KEYS.down} onSelect={run("down")}>Split down</Item>
      {(!has("dev") || !has("boot")) && <DropdownMenuSeparator />}
      {!has("dev") && <Item onSelect={() => dock.openView("dev", group.id)}>Dev server</Item>}
      {!has("boot") && <Item onSelect={() => dock.openView("boot", group.id)}>Boot log</Item>}
      <DropdownMenuSeparator />
      <Item icon={<RotateCw />} disabled={health === "restarting"} onSelect={() => void restartPreview().catch(() => {})}>Restart dev server</Item>
      <Item icon={<Eraser />} keys={KEYS.clear} onSelect={run("clear")}>Clear</Item>
      <DropdownMenuSeparator />
      <Item icon={<Keyboard />} onSelect={dock.showKeys}>Keyboard shortcuts</Item>
    </>
  );
}

/** A group's right end: the split buttons, and what the keys are doing in the active group. */
export function GroupTools({ group, isGroupActive }: IDockviewHeaderActionsProps) {
  const dock = useDock();
  const run = (a: Action) => () => dock.act(a, group.activePanel?.id);
  return (
    <div className="flex h-full items-center gap-0.5 px-1.5">
      {isGroupActive && dock.armed && <Kbd className="mr-1">⌃b</Kbd>}
      {isGroupActive && dock.lineMode && <span className="mr-1 text-2xs whitespace-nowrap text-muted-foreground">Line mode</span>}
      <BarButton label="Split right" keys={KEYS.right} onClick={run("right")}><Columns2 /></BarButton>
      <BarButton label="Split down" keys={KEYS.down} onClick={run("down")}><Rows2 /></BarButton>
    </div>
  );
}

/** No tabs left. */
export function Empty() {
  const dock = useDock();
  return (
    <div className="grid h-full place-items-center bg-term">
      <Button size="sm" variant="outline" onClick={() => dock.act("add")}><Plus className="size-3.5" /> New shell</Button>
    </div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  [KEYS.add, "New shell"],
  [KEYS.right, "Split right"],
  [KEYS.down, "Split down"],
  [KEYS.close, "Close the tab"],
  [KEYS.clear, "Clear"],
];

const PREFIX_KEYS: Array<[string, string]> = [
  ["c", "New shell"],
  ["%", "Split right"],
  ['"', "Split down"],
  ["← ↑ → ↓", "Move between splits"],
  ["o", "Next split"],
  ["z", "Zoom the split"],
  ["n  p", "Next, previous tab"],
  ["0 – 9", "Go to a tab"],
  [",", "Rename the tab"],
  ["x", "Close the tab"],
  ["&", "Close the split"],
  ["⌃b", "Send ⌃b to the shell"],
];

/** Every shortcut, and the tmux keys. */
export function KeysSheet({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" onCloseAutoFocus={(e) => { e.preventDefault(); onDone(); }}>
        <DialogHeader><DialogTitle>Keyboard shortcuts</DialogTitle></DialogHeader>
        <DialogBody className="space-y-4">
          <Keys rows={SHORTCUTS} />
          <div className="space-y-2 border-t pt-4">
            <p className="text-xs text-muted-foreground">tmux keys: press <Kbd>⌃b</Kbd>, then</p>
            <Keys rows={PREFIX_KEYS} />
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Keys({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 text-xs">
      {rows.filter(([k]) => k).map(([k, what]) => (
        <Fragment key={what}>
          <dt className="flex gap-1">{k.split(/\s{2}|(?<=[←↑→↓]) /).map((x) => <Kbd key={x}>{x}</Kbd>)}</dt>
          <dd className="text-muted-foreground">{what}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

function Item({ icon, keys, children, ...props }: { icon?: ReactNode; keys?: string; children: ReactNode } & ComponentProps<typeof DropdownMenuItem>) {
  return (
    <DropdownMenuItem className="text-ui [&_svg]:text-muted-foreground" {...props}>
      {icon ?? <span className="size-3.5" aria-hidden />}
      {children}
      {keys && <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
}

function BarButton({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={label} onClick={onClick} className="size-7 text-muted-foreground hover:text-foreground [&_svg]:size-3.5">
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}{keys && <span className="ml-1.5 font-mono opacity-60">{keys}</span>}</TooltipContent>
    </Tooltip>
  );
}
