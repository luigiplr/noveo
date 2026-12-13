import { useCallback, useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import type { FxTerminal } from "libfx/browser";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { XTerm } from "./XTerm";
import { startFx, terminalSupported } from "@/ui/fxHost";
import { useFactory } from "@/ui/factory";

/** The real fx terminal UI (libfx's fx-term.wasm) on xterm.js, with the in-tab Linux as its workspace. */
export function FxTerminalPane({ active }: { active: boolean }) {
  const settings = useFactory((s) => s.settings);
  const [generation, setGeneration] = useState(0);
  const [exit, setExit] = useState<number | null>(null);
  const fxRef = useRef<FxTerminal | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const projectId = useFactory((s) => s.projectId);
  const projectRev = useFactory((s) => s.projectRev);
  const relay = useFactory((s) => s.relay);
  // A new model source, or another project (its own conversations), restarts fx.
  const identity = JSON.stringify([settings.preset, settings.baseUrl, settings.apiKey.trim(), settings.headers, settings.model.trim(), settings.network, relay, projectId, projectRev]);

  const lastIdentity = useRef(identity);
  useEffect(() => {
    if (lastIdentity.current === identity) return;
    lastIdentity.current = identity;
    setGeneration((g) => g + 1);
  }, [identity]);

  const onReady = useCallback((term: Terminal) => {
    termRef.current = term;
    let stopped = false;
    setExit(null);
    void startFx(term, settings).then(
      (fx) => {
        if (stopped) return fx.abort();
        fxRef.current = fx;
        void fx.exited.then((code) => !stopped && setExit(code));
        void fx.interactive.then(() => active && term.focus(), () => {});
      },
      (err) => {
        term.write(`\r\n\x1b[31mfx could not start: ${String(err?.message ?? err)}\x1b[0m\r\n`);
        setExit(1);
      },
    );
    return () => {
      stopped = true;
      fxRef.current?.abort();
      fxRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation]);

  useEffect(() => {
    if (active) requestAnimationFrame(() => termRef.current?.focus());
  }, [active]);

  if (!terminalSupported())
    return <Notice title="This browser can't run fx" body="fx runs as WebAssembly with JSPI, which needs a recent Chrome." />;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1">
        {projectId !== null && <XTerm key={generation} onReady={onReady} onResize={() => fxRef.current?.resize()} />}
        {exit !== null && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-2.5 text-xs backdrop-blur">
            <span className="text-muted-foreground">fx exited{exit ? ` with code ${exit}` : ""}.</span>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={() => setGeneration((g) => g + 1)}>
              <RotateCw className="size-3" /> Restart fx
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-xs">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
