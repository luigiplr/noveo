import { useCallback, useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import { Loader2 } from "lucide-react";
import { XTerm } from "./XTerm";
import { attachShell, type Attached } from "@/ui/linuxShell";
import { useFactory } from "@/ui/factory";
import { BootLogView } from "./BootLog";
import { cn } from "@/ui/utils";

/** An interactive shell into the in-tab Linux. Mounted on first view and kept alive. */
export function LinuxPane({ active }: { active: boolean }) {
  const linuxReady = useFactory((s) => s.linuxReady);
  const [mode, setMode] = useState<Attached["mode"] | null>(null);
  const shell = useRef<Attached | null>(null);
  const term = useRef<Terminal | null>(null);
  const [view, setView] = useState<"shell" | "log">("shell");

  const onReady = useCallback((t: Terminal) => {
    term.current = t;
    let gone = false;
    void attachShell(t).then((a) => {
      if (gone) return a.dispose();
      shell.current = a;
      setMode(a.mode);
      a.resize();
      t.focus();
    });
    return () => {
      gone = true;
      shell.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (active && view === "shell") requestAnimationFrame(() => term.current?.focus());
  }, [active, view]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b px-3">
        <div className="flex items-center gap-0.5">
          {(["shell", "log"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={cn(
                "rounded px-2 py-0.5 text-[12px] transition-colors",
                view === v ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v === "shell" ? "Shell" : "Boot log"}
            </button>
          ))}
        </div>
        {view === "shell" && mode === "line" && <span className="ml-auto font-mono text-[11px] text-muted-foreground">line mode</span>}
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0" hidden={view !== "shell"}>
          <XTerm onReady={onReady} onResize={() => shell.current?.resize()} />
          {!linuxReady && (
            <div className="absolute inset-0 grid place-items-center bg-term text-xs text-muted-foreground">
              <span className="flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Starting Linux…</span>
            </div>
          )}
        </div>
        {view === "log" && <BootLogView className="absolute inset-0" />}
      </div>
    </div>
  );
}
