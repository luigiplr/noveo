// The Linux tab's terminal tabs, across the top as in a browser or an editor: Shell, Dev server
// (its state as a dot), Boot log and any more shells; a new-shell button and a menu of the rest;
// the split buttons on the right. Shortcuts are taught by tooltips and the menu, and the tmux
// keys (Ctrl-b, then…) keep working for those who know them.
import { Fragment, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ChevronDown, Columns2, Eraser, Keyboard, Plus, RotateCw, Rows2, X } from "lucide-react";
import { restartPreview, useFactory } from "@/ui/factory";
import * as T from "@/ui/termLayout";
import { HEALTH } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NO_AUTOFILL } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/ui/utils";
import { KEYS, type Action, type Prompt } from "./linuxTmux";

export function TabBar({ layout, armed, prompt, lineMode, onSelect, onClose, onRename, onRenamed, onOpen, onDone, act }: {
  layout: T.Layout;
  armed: boolean;
  prompt: Prompt | null;
  lineMode: boolean;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onRename: (tabId: string) => void;
  onRenamed: (tabId: string, title: string | null) => void;
  /** Goes to the dev server's or the boot log's tab, opening it again if it was closed. */
  onOpen: (view: T.View) => void;
  /** Focus goes back to the pane (after a menu or the keys sheet closes). */
  onDone: () => void;
  act: (a: Action) => void;
}) {
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const list = useRef<HTMLDivElement>(null);
  const [keys, setKeys] = useState(false);
  // "Keyboard shortcuts" in the menu: the sheet opens once the menu has closed.
  const toKeys = useRef(false);

  // The open tab stays in view when the tabs overflow.
  useLayoutEffect(() => {
    const el = list.current;
    const cur = el?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!el || !cur) return;
    if (cur.offsetLeft < el.scrollLeft) el.scrollLeft = cur.offsetLeft;
    else if (cur.offsetLeft + cur.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = cur.offsetLeft + cur.offsetWidth - el.clientWidth;
  }, [layout.active, layout.tabs.length]);

  if (prompt?.kind === "confirm") {
    return (
      <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-warn/15 px-3 text-ui">
        <span className="truncate">{prompt.text}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><Kbd>y</Kbd> or <Kbd>n</Kbd></span>
      </div>
    );
  }

  const has = (view: T.View) => layout.tabs.some((t) => T.leaves(t.root).some((x) => x.view === view));
  const h = HEALTH[health];
  const run = (a: Action) => () => act(a);

  return (
    <div className="@container flex h-9 shrink-0 items-stretch border-b bg-surface select-none">
      <div ref={list} role="tablist" aria-label="Terminals" className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]">
        {layout.tabs.map((t) => {
          const on = t.id === layout.active;
          const dev = T.leaves(t.root).some((x) => x.view === "dev");
          if (prompt?.kind === "rename" && prompt.tabId === t.id) {
            return (
              <input
                key={t.id}
                {...NO_AUTOFILL}
                autoFocus
                defaultValue={t.title}
                aria-label="Tab name"
                maxLength={40}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => onRenamed(t.id, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); onRenamed(t.id, e.currentTarget.value); }
                  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onRenamed(t.id, null); }
                }}
                className="my-1 w-32 shrink-0 rounded-md border border-input bg-background px-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            );
          }
          return (
            <div key={t.id} className={cn("group relative flex shrink-0 items-center border-b-2", on ? "border-foreground bg-term" : "border-transparent hover:bg-accent/60")}>
              <button
                type="button"
                role="tab"
                aria-selected={on}
                title="Double-click to rename"
                onClick={() => onSelect(t.id)}
                onDoubleClick={() => onRename(t.id)}
                className={cn(
                  "flex h-full items-center gap-2 pr-7 pl-3 text-ui whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {dev && <span className={cn("size-1.5 shrink-0 rounded-full", h.dot)} aria-hidden />}
                {t.title}
                {dev && <span className="sr-only">, {h.label}</span>}
              </button>
              <button
                type="button"
                aria-label={`Close ${t.title}`}
                onClick={() => onClose(t.id)}
                className={cn(
                  "absolute right-1.5 grid size-5 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-3",
                  on ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                )}
              >
                <X />
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center pl-1">
        <BarButton label="New shell" keys={KEYS.add} onClick={run("add")}><Plus /></BarButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="More" className="h-7 w-5 text-muted-foreground hover:text-foreground"><ChevronDown className="size-3.5" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56" onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (toKeys.current) { toKeys.current = false; setKeys(true); } else onDone();
          }}>
            <Item icon={<Plus />} keys={KEYS.add} onSelect={run("add")}>New shell</Item>
            <Item icon={<Columns2 />} keys={KEYS.right} onSelect={run("right")}>Split right</Item>
            <Item icon={<Rows2 />} keys={KEYS.down} onSelect={run("down")}>Split down</Item>
            {(!has("dev") || !has("boot")) && <DropdownMenuSeparator />}
            {!has("dev") && <Item onSelect={() => onOpen("dev")}>Dev server</Item>}
            {!has("boot") && <Item onSelect={() => onOpen("boot")}>Boot log</Item>}
            <DropdownMenuSeparator />
            <Item icon={<RotateCw />} disabled={health === "restarting"} onSelect={() => void restartPreview().catch(() => {})}>Restart dev server</Item>
            <Item icon={<Eraser />} keys={KEYS.clear} onSelect={run("clear")}>Clear</Item>
            <DropdownMenuSeparator />
            <Item icon={<Keyboard />} onSelect={() => { toKeys.current = true; }}>Keyboard shortcuts</Item>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <span className="flex-1" />
      <Popover open={keys} onOpenChange={setKeys}>
        <PopoverAnchor asChild>
          <div className="flex shrink-0 items-center gap-0.5 px-1.5">
            {armed && <Kbd className="mr-1">⌃b</Kbd>}
            {lineMode && <span className="mr-1 text-2xs text-muted-foreground @max-[440px]:hidden">Line mode</span>}
            <span className="flex items-center gap-0.5 @max-[440px]:hidden">
              <BarButton label="Split right" keys={KEYS.right} onClick={run("right")}><Columns2 /></BarButton>
              <BarButton label="Split down" keys={KEYS.down} onClick={run("down")}><Rows2 /></BarButton>
            </span>
          </div>
        </PopoverAnchor>
        <KeysSheet onDone={onDone} />
      </Popover>
    </div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  [KEYS.add, "New shell"],
  [KEYS.right, "Split right"],
  [KEYS.down, "Split down"],
  [KEYS.close, "Close the pane"],
  [KEYS.clear, "Clear"],
];

const PREFIX_KEYS: Array<[string, string]> = [
  ["c", "New shell"],
  ["%", "Split right"],
  ['"', "Split down"],
  ["← ↑ → ↓", "Move between panes"],
  ["o", "Next pane"],
  ["z", "Zoom the pane"],
  ["x", "Close the pane"],
  ["n  p", "Next, previous tab"],
  ["0 – 9", "Go to a tab"],
  [",", "Rename the tab"],
  ["&", "Close the tab"],
  ["⌃b", "Send ⌃b to the shell"],
];

/** Every shortcut, and the tmux keys. Opened from the menu. */
function KeysSheet({ onDone }: { onDone: () => void }) {
  return (
    <PopoverContent align="end" className="max-h-[min(32rem,var(--radix-popover-content-available-height))] w-72 overflow-y-auto p-0" onCloseAutoFocus={(e) => { e.preventDefault(); onDone(); }}>
      <div className="border-b px-3 py-2 text-ui font-medium">Keyboard shortcuts</div>
      <Keys rows={SHORTCUTS} />
      <div className="flex items-center justify-between border-y bg-surface px-3 py-1.5 text-xs text-muted-foreground">
        <span>tmux keys</span>
        <span>Press <Kbd>⌃b</Kbd>, then</span>
      </div>
      <Keys rows={PREFIX_KEYS} />
    </PopoverContent>
  );
}

function Keys({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-xs">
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
