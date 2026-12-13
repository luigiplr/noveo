import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import * as linux from "@/linux";
import { cn } from "@/ui/utils";

type LogApi = { bootLog?: () => string[]; onBootLog?: (l: (line: string) => void) => () => void };
const api = linux as unknown as LogApi;

/** unkernel's boot stages, its log and the kernel console, as linux.ts records them. */
export function useBootLog(): string[] {
  const [lines, setLines] = useState<string[]>(() => api.bootLog?.() ?? []);
  useEffect(() => {
    if (!api.onBootLog) return;
    setLines(api.bootLog?.() ?? []);
    let queued: string[] = [];
    let raf = 0;
    const off = api.onBootLog((line) => {
      queued.push(line);
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        const add = queued;
        queued = [];
        setLines((l) => [...l, ...add]);
      });
    });
    return () => { off(); cancelAnimationFrame(raf); };
  }, []);
  return lines;
}

export const bootLogAvailable = () => typeof api.bootLog === "function";

/** The boot log, monospace, following its end unless the reader scrolled up. */
export function BootLogView({ className, compact }: { className?: string; compact?: boolean }) {
  const lines = useBootLog();
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className={cn("flex min-h-0 flex-col bg-term", className)}>
      <div className="flex shrink-0 items-center border-b px-3 py-1">
        <span className="font-mono text-[11px] text-muted-foreground">{lines.length} lines</span>
        <button
        onClick={() => {
          void navigator.clipboard?.writeText(lines.join("\n")).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          });
        }}
        className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
        }}
        className={cn("min-h-0 flex-1 overflow-auto font-mono leading-[1.55] text-muted-foreground", compact ? "px-3 py-2.5 text-[11px]" : "px-4 py-3 text-[11.5px]")}
      >
        {lines.length === 0 ? (
          <p>{bootLogAvailable() ? "Nothing logged yet." : "This build of linux.ts keeps no boot log."}</p>
        ) : (
          lines.map((l, i) => (
            <div key={i} className={cn("whitespace-pre-wrap break-all", /error|fail|panic/i.test(l) && "text-destructive", /answered its first page|ready/i.test(l) && "text-foreground")}>
              {l}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
