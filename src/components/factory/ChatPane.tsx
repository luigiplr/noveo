import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Check, ChevronRight, Eye, FilePen, FileText, FolderTree, Loader2, MousePointer2, Square, SquareTerminal, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { send, stop, useFactory, type ChatItem } from "@/ui/factory";
import { modelLabel, providerLabel } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { useElapsed } from "./useElapsed";

const EXAMPLES: Array<[string, string]> = [
  ["Pomodoro timer", "A pomodoro timer with a big circular progress ring and a log of finished sessions."],
  ["Tip calculator", "A tip calculator with a split-the-bill slider and a receipt-style summary."],
  ["Kanban board", "A kanban board with three columns, drag and drop, saved to localStorage."],
];

export function ChatPane({ onOpenSettings }: { onOpenSettings: () => void }) {
  const chat = useFactory((s) => s.chat);
  const busy = useFactory((s) => s.busy);
  const [text, setText] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [chat]);

  async function submit() {
    const t = text.trim();
    if (!t || busy) return;
    setHint(null);
    stick.current = true;
    const started = send(t);
    // send() returns at once with a reason when it can't start; otherwise the turn runs.
    const quick = await Promise.race([started, new Promise<"running">((r) => setTimeout(() => r("running"), 50))]);
    if (typeof quick === "string" && quick !== "running") setHint(quick);
    else setText("");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {chat.length === 0 ? (
          <Empty onPick={(t) => { setText(t); input.current?.focus(); }} />
        ) : (
          <div className="flex flex-col gap-3 px-4 py-4">
            {chat.map((item) => <Item key={item.id} item={item} />)}
          </div>
        )}
      </div>
      <Composer
        inputRef={input}
        text={text}
        setText={setText}
        busy={busy}
        hint={hint}
        onSubmit={submit}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
}

function Empty({ onPick }: { onPick: (t: string) => void }) {
  return (
    <div className="flex h-full flex-col justify-end px-5 pb-6">
      <div className="max-w-md">
        <h2 className="text-[15px] font-medium tracking-tight">Describe a small app</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          The agent builds it as a Next.js app and shows it on the right.
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {EXAMPLES.map(([label, prompt]) => (
            <button
              key={label}
              onClick={() => onPick(prompt)}
              className="rounded-full border bg-background px-3 py-1 text-[12.5px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Composer({ inputRef, text, setText, busy, hint, onSubmit, onOpenSettings }: {
  inputRef: React.RefObject<HTMLTextAreaElement | null>; text: string; setText: (t: string) => void; busy: boolean; hint: string | null; onSubmit: () => void; onOpenSettings: () => void;
}) {
  const settings = useFactory((s) => s.settings);
  const activity = useFactory((s) => s.activity);
  const started = useFactory((s) => s.turnStartedAt);
  const elapsed = useElapsed(started);
  return (
    <div className="border-t p-3">
      {busy && (
        <div className="mb-2 flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-agent/60" />
            <span className="relative inline-flex size-2 rounded-full bg-agent" />
          </span>
          <span className="truncate">{activity || "working"}</span>
          <span className="ml-auto font-mono tabular-nums">{elapsed}</span>
        </div>
      )}
      <div className="rounded-lg border bg-background shadow-xs transition-colors focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/15">
        <Textarea
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSubmit();
            }
          }}
          rows={2}
          placeholder={busy ? "The agent is working…" : "What should it build?"}
          className="max-h-48 min-h-[3.25rem] resize-none border-0 bg-transparent px-3 py-2.5 text-[13.5px] shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center gap-2 px-2 pb-2">
          <button onClick={onOpenSettings} className="truncate rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            {modelLabel(settings.model)} · {providerLabel(settings)}
          </button>
          <span className="ml-auto" />
          {busy ? (
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={stop}>
              <Square className="size-3 fill-current" /> Stop
            </Button>
          ) : (
            <Button size="icon" className="size-7 rounded-md" disabled={!text.trim()} onClick={onSubmit} aria-label="Build">
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {hint && <p className="mt-2 px-1 text-xs text-destructive">{hint}</p>}
    </div>
  );
}

const TOOL_ICON: Record<string, typeof FilePen> = {
  write_file: FilePen,
  edit_file: FilePen,
  read_file: FileText,
  list_files: FolderTree,
  check_preview: Eye,
  browser: MousePointer2,
  run: SquareTerminal,
};

function Item({ item }: { item: ChatItem }) {
  if (item.kind === "user")
    return (
      <div className="ml-8 self-end rounded-lg rounded-br-sm bg-secondary px-3 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap">
        {item.text}
      </div>
    );
  if (item.kind === "agent") return <div className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{inline(item.text)}</div>;
  if (item.kind === "meta")
    return (
      <div className={cn("text-xs leading-relaxed", item.tone === "error" ? "rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive" : "text-muted-foreground")}>
        {item.text}
      </div>
    );
  return <ToolRow item={item} />;
}

function ToolRow({ item }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const Icon = TOOL_ICON[item.name] ?? Wrench;
  return (
    <div className="-my-1">
      <button
        onClick={() => item.detail && setOpen((o) => !o)}
        className={cn(
          "group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left font-mono text-[11.5px] text-muted-foreground transition-colors",
          item.detail && "hover:bg-accent",
        )}
      >
        <Icon className="size-3.5 shrink-0 opacity-70" />
        <span className="shrink-0 text-foreground/85">{item.name}</span>
        <span className="min-w-0 flex-1 truncate">{item.arg}</span>
        {item.state === "run" && <Loader2 className="size-3.5 shrink-0 animate-spin text-agent" />}
        {item.state === "done" && <Check className="size-3.5 shrink-0 text-ok" />}
        {item.state === "error" && <X className="size-3.5 shrink-0 text-destructive" />}
        {item.detail && <ChevronRight className={cn("size-3 shrink-0 opacity-0 transition group-hover:opacity-60", open && "rotate-90 opacity-60")} />}
      </button>
      {open && item.detail && (
        <pre className="mt-1 mb-1 ml-6 max-h-64 overflow-auto rounded-md border bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
          {item.detail}
        </pre>
      )}
    </div>
  );
}

/** `code` spans in the agent's text. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i} className="rounded bg-muted px-1 py-px font-mono text-[12px]">{part.slice(1, -1)}</code>
    ) : (
      part
    ),
  );
}
