// The Linux tab's status line, as tmux draws it: the windows on the left; the dev server, the
// time and the tools on the right; and the sheet of prefix keys.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CircleHelp, Columns2, Plus, Rows2, X } from "lucide-react";
import { prefs, useFactory } from "@/ui/factory";
import { NEXT_PORT } from "@/linux";
import { watchLayout } from "@/ui/popout";
import type * as T from "@/ui/termLayout";
import { HEALTH } from "./DevServerPane";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/ui/utils";
import { NO_AUTOFILL } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { TMUX, type Action, type Prompt } from "./linuxTmux";

/** tmux's status line: `[noveo] 0:shell* 1:dev …` on the left; the dev server, the time and the tools on the right. */
export function StatusLine({ layout, zoomed, armed, prompt, lineMode, onSelect, onRename, onRenamed, onDone, act }: {
  layout: T.Layout;
  zoomed: (tabId: string) => boolean;
  armed: boolean;
  prompt: Prompt | null;
  lineMode: boolean;
  onSelect: (tabId: string) => void;
  onRename: (tabId: string) => void;
  onRenamed: (tabId: string, title: string | null) => void;
  /** Focus goes back to the pane (after the keys sheet closes). */
  onDone: () => void;
  act: (a: Action) => void;
}) {
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const now = useClock();
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [more, setMore] = useState({ left: false, right: false });
  const [firstTime] = useState(() => !prefs.get("linux.keysHint", false));
  const [hint, setHint] = useState(firstTime);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    return watchLayout(el, () => { if (el.clientWidth) setWidth(el.clientWidth); });
  }, [prompt]);
  // The first time the pane opens: a word on the prefix keys, once.
  useEffect(() => {
    if (!firstTime) return;
    prefs.set("linux.keysHint", true);
    const t = setTimeout(() => setHint(false), 12_000);
    return () => clearTimeout(t);
  }, [firstTime]);
  // The prefix key pressed: the hint has done its job.
  if (armed && hint) setHint(false);
  // The window list scrolls to keep the current one in view; < and > say there are more.
  // oxlint-disable-next-line react/exhaustive-deps -- measures the DOM after every render
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const cur = el.querySelector<HTMLElement>("[aria-selected=true]");
    if (cur) {
      if (cur.offsetLeft < el.scrollLeft + 4) el.scrollLeft = cur.offsetLeft - 4;
      else if (cur.offsetLeft + cur.offsetWidth > el.scrollLeft + el.clientWidth - 4) el.scrollLeft = cur.offsetLeft + cur.offsetWidth - el.clientWidth + 4;
    }
    const m = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 };
    if (m.left !== more.left || m.right !== more.right) setMore(m);
  });

  const renaming = prompt?.kind === "rename" ? layout.tabs.find((t) => t.id === prompt.tabId) : undefined;
  if (prompt?.kind === "confirm" || renaming) {
    return (
      <div className="flex h-7 shrink-0 items-center gap-2 bg-warn px-3 font-mono text-xs text-black">
        {renaming ? (
          <>
            <span className="shrink-0 opacity-70">(rename-window)</span>
            <input
              {...NO_AUTOFILL}
              autoFocus
              defaultValue={renaming.title}
              aria-label="Window name"
              maxLength={40}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={(e) => onRenamed(renaming.id, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); onRenamed(renaming.id, e.currentTarget.value); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onRenamed(renaming.id, null); }
              }}
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
          </>
        ) : (
          <span className="truncate">{prompt?.kind === "confirm" ? prompt.text : ""}</span>
        )}
      </div>
    );
  }

  const h = HEALTH[health];
  const cur = layout.tabs.findIndex((t) => t.id === layout.active);
  // What fits: the port and date go first, then the time, then the split buttons (the keys sheet has them).
  const roomy = width >= 640, mid = width >= 440, tight = width < 340;
  return (
    <div ref={bar} className={cn("relative flex h-7 shrink-0 items-center gap-1 px-1 font-mono text-xs select-none", TMUX.bar)}>
      {hint && (
        <div className="absolute right-1.5 bottom-full z-30 mb-1.5 flex items-center gap-2 rounded-md border bg-popover py-1 pr-1 pl-2.5 font-sans text-xs text-popover-foreground shadow-sm animate-in fade-in slide-in-from-bottom-1">
          <span><Kbd>⌃b</Kbd> then <Kbd>c</Kbd> <Kbd>%</Kbd> <Kbd>"</Kbd> … for windows and splits. <span className="text-muted-foreground">? lists them all.</span></span>
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => setHint(false)} className="text-muted-foreground hover:text-foreground"><X /></Button>
        </div>
      )}
      <span className="shrink-0 px-1.5 opacity-75">[noveo]</span>
      {more.left && <span className="shrink-0 opacity-50" aria-hidden>‹</span>}
      <div ref={list} role="tablist" aria-label="Windows" className="relative flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-hidden whitespace-nowrap">
        {layout.tabs.map((t, i) => {
          const on = i === cur;
          // tmux's flags: * the current window, - the one before it, Z a zoomed pane.
          const flag = (on ? "*" : i === cur - 1 ? "-" : "") + (zoomed(t.id) ? "Z" : "");
          return (
            <button type="button"
              key={t.id}
              role="tab"
              aria-selected={on}
              title="Double-click to rename"
              onClick={() => onSelect(t.id)}
              onDoubleClick={() => onRename(t.id)}
              className={cn("h-6 shrink-0 rounded px-2 transition-colors", TMUX.focus, on ? TMUX.on : TMUX.hover)}
            >
              {i}:{t.title}<span className={cn(!flag && "invisible")}>{flag || "*"}</span>
            </button>
          );
        })}
      </div>
      {more.right && <span className="shrink-0 opacity-50" aria-hidden>›</span>}
      {armed && <span className={cn("shrink-0 rounded px-1.5 leading-5", TMUX.on)}>⌃b</span>}
      {lineMode && roomy && <span className="shrink-0 opacity-70">line mode</span>}
      <span className="flex shrink-0 items-center gap-1.5 px-1" title={`next dev: ${h.label.toLowerCase()}`}>
        <span className={cn("size-2 rounded-full", h.dot)} aria-hidden />
        {mid && <span>next :{NEXT_PORT}</span>}
        <span className="sr-only">{h.label}</span>
      </span>
      {!tight && <span className="shrink-0 px-1 tabular-nums opacity-80">{now.time}{roomy && ` ${now.date}`}</span>}
      <span className="flex shrink-0 items-center">
        <BarButton label="New window" keys="⌃b c" onClick={() => act("add")}><Plus /></BarButton>
        {mid && <BarButton label="Split right" keys="⌃b %" onClick={() => act("right")}><Columns2 /></BarButton>}
        {mid && <BarButton label="Split down" keys='⌃b "' onClick={() => act("down")}><Rows2 /></BarButton>}
        <KeysSheet act={act} onDone={onDone} />
      </span>
    </div>
  );
}

const PREFIX_KEYS: Array<[string, string]> = [
  ["c", "New window"],
  ["%", "Split right"],
  ['"', "Split down"],
  ["← ↑ → ↓", "Move between panes"],
  ["o", "Next pane"],
  ["z", "Zoom the pane"],
  ["x", "Close the pane"],
  ["n  p", "Next, previous window"],
  ["0 – 9", "Go to a window"],
  [",", "Rename the window"],
  ["&", "Close the window"],
  ["⌃b", "Send ⌃b to the shell"],
];

/** The ? in the status line: the prefix keys, and the split buttons when the bar has no room for them. */
function KeysSheet({ act, onDone }: { act: (a: Action) => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const run = (a: Action) => { setOpen(false); act(a); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Keys" className={cn("grid size-7 place-items-center rounded opacity-75 hover:opacity-100 [&_svg]:size-3.5", TMUX.hover, TMUX.focus)}>
              <CircleHelp />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">Keys</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" className="w-72 p-0" onCloseAutoFocus={(e) => { e.preventDefault(); onDone(); }}>
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-ui font-medium">Keys</span>
          <span className="text-xs text-muted-foreground">Press <Kbd>⌃b</Kbd>, then</span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-xs">
          {PREFIX_KEYS.map(([k, what]) => (
            <Fragment key={k}>
              <dt className="flex gap-1">{k.split(/\s{2}|(?<=[←↑→↓]) /).map((x) => <Kbd key={x}>{x}</Kbd>)}</dt>
              <dd className="text-muted-foreground">{what}</dd>
            </Fragment>
          ))}
        </dl>
        <div className="flex gap-1 border-t p-1.5">
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("add")}><Plus className="size-3.5" /> Window</Button>
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("right")}><Columns2 className="size-3.5" /> Right</Button>
          <Button variant="ghost" size="sm" className="h-7 flex-1 gap-1.5 text-xs" onClick={() => run("down")}><Rows2 className="size-3.5" /> Down</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function useClock() {
  const read = () => {
    const d = new Date();
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const date = `${String(d.getDate()).padStart(2, "0")}-${d.toLocaleString("en", { month: "short" })}-${String(d.getFullYear()).slice(2)}`;
    return { time, date };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function BarButton({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} onClick={onClick} className={cn("grid size-7 place-items-center rounded opacity-75 hover:opacity-100 [&_svg]:size-3.5", TMUX.hover, TMUX.focus)}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label} <span className="ml-1 font-mono opacity-60">{keys}</span></TooltipContent>
    </Tooltip>
  );
}
