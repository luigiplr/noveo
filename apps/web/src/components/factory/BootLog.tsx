import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import * as linux from "@/linux";
import { cn } from "@/ui/utils";
import { Button } from "@/components/ui/button";

type LogApi = { bootLog?: () => string[]; onBootLog?: (l: (line: string) => void) => () => void };
const api = linux as unknown as LogApi;

/** unkernel's boot stages, its log and the kernel console, as linux.ts records them. */
function useBootLog(): string[] {
  const [lines, setLines] = useState<string[]>(() => api.bootLog?.() ?? []);
  useEffect(() => {
    if (!api.onBootLog) return;
    let queued: string[] = [];
    // The first frame catches up on lines logged between the render and this subscription.
    let resync = true;
    const flush = () => {
      raf = 0;
      const add = queued;
      queued = [];
      if (resync) {
        resync = false;
        setLines(api.bootLog?.() ?? []);
      } else setLines((l) => [...l, ...add]);
    };
    let raf = requestAnimationFrame(flush);
    const off = api.onBootLog((line) => {
      queued.push(line);
      if (!raf) raf = requestAnimationFrame(flush);
    });
    return () => { off(); cancelAnimationFrame(raf); };
  }, []);
  return lines;
}

const bootLogAvailable = () => typeof api.bootLog === "function";

/** A line worth red. A healthy boot prints an empty list of failures ("failures:[]"), which isn't. */
const TROUBLE = /error|\bfail(s|ed|ure)?\b|failures:\[[^\]]|panic/i;

/** The boot log, monospace, following its end unless the reader scrolled up. */
export function BootLogView({ className, compact }: { className?: string; compact?: boolean }) {
  const lines = useBootLog();
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [copied, setCopied] = useState(false);
  // The log keeps up to 2000 lines: only the ones in view are in the DOM. Lines wrap, so each
  // is measured once it renders.
  const pad = compact ? 10 : 12;
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual returns a mutable instance; the compiler skips this component
  const rows = useVirtualizer({
    count: lines.length,
    getScrollElement: () => box.current,
    estimateSize: () => (compact ? 17 : 18),
    paddingStart: pad,
    paddingEnd: pad,
    overscan: 12,
  });

  useEffect(() => {
    if (stick.current && lines.length) rows.scrollToIndex(lines.length - 1, { align: "end" });
  }, [lines.length, rows]);

  return (
    <div className={cn("flex min-h-0 flex-col bg-term", className)}>
      <div className="flex shrink-0 items-center border-b px-3 py-1">
        <span className="font-mono text-2xs text-muted-foreground">{lines.length} lines</span>
        <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          void navigator.clipboard?.writeText(lines.join("\n")).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          });
        }}
        className="ml-auto h-5 text-2xs font-normal text-muted-foreground hover:text-foreground"
      >
        {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
        }}
        className={cn("min-h-0 flex-1 overflow-auto font-mono leading-[1.55] text-muted-foreground", compact ? "px-3 text-2xs" : "px-4 text-2xs")}
      >
        {lines.length === 0 ? (
          <p style={{ paddingBlock: pad }}>{bootLogAvailable() ? "Nothing logged yet." : "No boot log."}</p>
        ) : (
          <div className="relative w-full" style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((r) => {
              const l = lines[r.index]!;
              return (
                <div
                  key={r.key}
                  data-index={r.index}
                  ref={rows.measureElement}
                  className={cn("absolute inset-x-0 top-0 whitespace-pre-wrap break-all", TROUBLE.test(l) && "text-destructive", /answered its first page|ready/i.test(l) && "text-foreground")}
                  style={{ transform: `translateY(${r.start}px)` }}
                >
                  {l}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
