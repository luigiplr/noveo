// The Linux tab's Dev server pane: next dev's log (/tmp/next.log) as it grows, read-only, with
// the server's state, its port and Restart. It follows the end unless scrolled up, when a
// "Jump to latest" button appears. Next writes its log to a file, so it prints no colours of
// its own; lines are coloured here the way Next colours them in a terminal.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Terminal } from "@xterm/xterm";
import { ArrowDown, Eraser, RotateCw } from "lucide-react";
import * as linux from "@/linux";
import { linuxReady, restartPreview, useFactory } from "@/ui/factory";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/ui/utils";
import { XTerm } from "./XTerm";
import { Spinner } from "@/components/ui/spinner";

type Health = linux.PreviewHealth;
export const HEALTH: Record<Health, { label: string; dot: string }> = {
  starting: { label: "Starting", dot: "bg-warn animate-pulse motion-reduce:animate-none" },
  up: { label: "Running", dot: "bg-ok" },
  restarting: { label: "Restarting", dot: "bg-warn animate-pulse motion-reduce:animate-none" },
  down: { label: "Stopped", dot: "bg-destructive" },
};

/** The dev server's state as a dot (for the tab). */
export function HealthDot({ className }: { className?: string }) {
  const h = useFactory((s) => s.previewHealth) ?? "starting";
  return <span className={cn("size-1.5 shrink-0 rounded-full", HEALTH[h].dot, className)} aria-hidden />;
}

const SGR = { reset: "\x1b[0m", dim: "\x1b[2m", bold: "\x1b[1m", red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m", cyan: "\x1b[36m", magenta: "\x1b[35m" };
/** One line of Next's output, coloured as Next does on a terminal (lines that carry colour already pass). */
function colour(line: string): string {
  if (line.includes("\x1b[") || !line.trim()) return line;
  const { reset, dim, bold, red, green, yellow, cyan, magenta } = SGR;
  let m: RegExpMatchArray | null;
  if ((m = line.match(/^(\s*)(▲)(.*)$/))) return `${m[1]}${magenta}${bold}${m[2]}${m[3]}${reset}`;
  if ((m = line.match(/^(\s*)(✓)(.*)$/))) return `${m[1]}${green}${m[2]}${reset}${m[3]}`;
  if ((m = line.match(/^(\s*)(○)(.*)$/))) return `${m[1]}${dim}${m[2]}${m[3]}${reset}`;
  if ((m = line.match(/^(\s*)(⚠)(.*)$/))) return `${m[1]}${yellow}${m[2]}${reset}${m[3]}`;
  if ((m = line.match(/^(\s*)([⨯✗×])(.*)$/))) return `${m[1]}${red}${m[2]}${m[3]}${reset}`;
  if ((m = line.match(/^(\s*)(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\S+) (\d{3})(.*)$/))) {
    const c = m[4][0] === "2" ? green : m[4][0] === "3" ? cyan : m[4][0] === "4" ? yellow : red;
    return `${m[1]}${bold}${m[2]}${reset} ${m[3]} ${c}${m[4]}${reset}${dim}${m[5]}${reset}`;
  }
  if (/\b(error|Error|ERR!|failed|Failed)\b/.test(line)) return `${red}${line}${reset}`;
  if (/^\s*-\s/.test(line)) return `${dim}${line}${reset}`; // "- Local: …", "- Environments: …"
  return line;
}

export function DevServerView({ onTerm, className, hidden }: { onTerm?: (t: Terminal | null) => void; className?: string; hidden?: boolean }) {
  const health = useFactory((s) => s.previewHealth) ?? "starting";
  const [behind, setBehind] = useState(false);
  const [busy, setBusy] = useState(false);
  // Until next dev writes its first line, the pane says it is waiting instead of showing nothing.
  const [got, setGot] = useState(false);
  const term = useRef<Terminal | null>(null);
  const follow = useRef<{ resize(c: number, r: number): void; close(): void } | null>(null);
  const onTermRef = useRef(onTerm);
  useLayoutEffect(() => { onTermRef.current = onTerm; });

  const onReady = useCallback((t: Terminal) => {
    term.current = t;
    onTermRef.current?.(t);
    t.options.disableStdin = true;
    t.options.cursorBlink = false;
    t.write("\x1b[?25l"); // no cursor
    let gone = false;
    const check = () => { const b = t.buffer.active; setBehind(b.viewportY < b.baseY); };
    const subs = [t.onScroll(check), t.onWriteParsed(check)];
    void linuxReady.then(async () => {
      if (gone) return;
      const f = await linux.followNextLog({ cols: t.cols, rows: t.rows });
      if (gone) return f.close();
      follow.current = f;
      const reader = f.output.getReader();
      const dec = new TextDecoder();
      let tail = "";
      for (;;) {
        const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
        if (done || gone) break;
        tail += dec.decode(value, { stream: true });
        const lines = tail.split(/\r?\n/);
        tail = lines.pop() ?? "";
        // tail's own notes (the file is new, truncated, replaced) aren't Next's output.
        const shown = lines.filter((l) => !l.startsWith("tail: "));
        if (shown.some((l) => l.trim())) setGot(true);
        if (shown.length) t.write(shown.map(colour).join("\r\n") + "\r\n");
      }
    }).catch((e) => { if (!gone) t.write(`\x1b[31m${String((e as Error)?.message ?? e)}\x1b[0m\r\n`); });
    return () => {
      gone = true;
      for (const s of subs) s.dispose();
      follow.current?.close();
      follow.current = null;
      term.current = null;
      onTermRef.current?.(null);
    };
  }, []);

  // Every start truncates the log and tail starts it again from the top: so does the view.
  const was = useRef(health);
  useEffect(() => {
    if (health === "restarting" && was.current !== "restarting") { term.current?.reset(); term.current?.write("\x1b[?25l"); setGot(false); }
    was.current = health;
  }, [health]);

  const restart = () => {
    setBusy(true);
    void restartPreview().catch(() => {}).finally(() => setBusy(false));
  };
  const h = HEALTH[health];
  const restarting = busy || health === "restarting";

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)} hidden={hidden}>
      {/* A pane title, as tmux draws one on the border (pane-border-status top). */}
      <div className="@container flex h-7 shrink-0 items-center gap-1.5 overflow-hidden border-b pr-0.5 pl-2.5 font-mono text-2xs text-muted-foreground">
        <span className={cn("size-1.5 shrink-0 rounded-full", h.dot)} aria-hidden />
        <span className="whitespace-nowrap text-foreground">{h.label.toLowerCase()}</span>
        <span className="hidden whitespace-nowrap @[15rem]:inline">next :{linux.NEXT_PORT}</span>
        <span className="mx-1.5 h-px min-w-3 flex-1 bg-border" aria-hidden />
        <TitleButton label={restarting ? "Restarting…" : "Restart next dev"} disabled={restarting} onClick={restart}>
          <RotateCw className={cn(restarting && "animate-spin")} />
        </TitleButton>
        <TitleButton label="Clear" onClick={() => term.current?.clear()}><Eraser /></TitleButton>
      </div>
      <div className="relative min-h-0 flex-1">
        <XTerm onReady={onReady} onResize={(t) => follow.current?.resize(t.cols, t.rows)} />
        {!got && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-muted-foreground">
            <span className="flex items-center gap-2"><Spinner /> Waiting for next dev…</span>
          </div>
        )}
        {behind && (
          <Button
            size="sm"
            variant="secondary"
            className="absolute bottom-3 left-1/2 h-6 -translate-x-1/2 gap-1 rounded-full px-2.5 text-2xs shadow-sm [&_svg]:size-3"
            onClick={() => term.current?.scrollToBottom()}
          >
            <ArrowDown /> Jump to latest
          </Button>
        )}
      </div>
    </div>
  );
}

function TitleButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick} className="size-7 shrink-0 text-muted-foreground hover:text-foreground">
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
