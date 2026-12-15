import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import type { FxTerminal } from "libfx/browser";
import RotateCw from "lucide-react/icons/rotate-cw";
import { Button } from "@/components/ui/button";
import { XTerm } from "./XTerm";
import { onSessionCommit, startFx, terminalSupported } from "@/ui/fxHost";
import { finishedHistory } from "@/ui/fxSync";
import { fromTerminal, newProjectCommand, requestClear, terminalIdle, terminalStep, useFactory } from "@/ui/factory";
import { FxMirror } from "./FxMirror";
import { TodoCard } from "./chat/TodoCard";

/**
 * The real fx terminal UI (libfx's fx-term.wasm) on xterm.js, with the in-tab Linux as its
 * workspace. It shares one conversation per project with the Chat, synced after each turn
 * (src/ui/fxSync.ts). One xterm for the page's life: fx restarts into it (a new model source,
 * another project, a Chat turn to show), out of sight when it can.
 */
export function FxTerminalPane({ active, onOpenSettings }: { active: boolean; onOpenSettings?: () => void }) {
  const settings = useFactory((s) => s.settings);
  const [exit, setExit] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  /** Files dropped or pasted: text goes in as a paste; fx's terminal in a tab can't take images or PDFs. */
  const takeFiles = (files: FileList | null) => {
    if (!files?.length) return false;
    const list = [...files];
    const binary = list.filter((f) => /^image\/|^application\/pdf$/.test(f.type) || /\.(png|jpe?g|gif|webp|pdf)$/i.test(f.name));
    if (binary.length) setNote("Images and PDFs work in Chat, not here.");
    for (const f of list.filter((x) => !binary.includes(x))) {
      void f.text().then((text) => fxRef.current?.write(`\x1b[200~${text}\x1b[201~`));
    }
    termRef.current?.focus();
    return true;
  };
  const fxRef = useRef<FxTerminal | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const boot = useRef<(() => void) | null>(null);
  const projectId = useFactory((s) => s.projectId);
  // The latest of each, for fx's callbacks.
  const openSettings = useRef(onOpenSettings);
  const settingsRef = useRef(settings);
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    openSettings.current = onOpenSettings;
    settingsRef.current = settings;
    activeRef.current = active;
  });
  const projectRev = useFactory((s) => s.projectRev);
  const fxRev = useFactory((s) => s.fxRev);
  // Whether fx is in the middle of a turn (its last save holds an unfinished one).
  const turning = useRef(false);
  // A restart that waits for the tab to be out of sight, or for fx's turn to end.
  const pending = useRef(false);
  // A Chat turn is running: the tab shows it (FxMirror) until fx has restarted on it.
  const busy = useFactory((s) => s.busy);
  const fxTurn = useFactory((s) => s.fxTurn);
  const mirrored = useRef(false);
  const [handoff, setHandoff] = useState(false);

  const onReady = useCallback((term: Terminal) => {
    termRef.current = term;
    let run = 0;
    const start = () => {
      const mine = ++run;
      pending.current = false;
      turning.current = false;
      fxRef.current?.abort();
      fxRef.current = null;
      setExit(null);
      terminalIdle(); // a turn fx had running is gone with it
      term.reset();
      void startFx(term, settingsRef.current, (cmd) => {
        if (cmd === "/new") void newProjectCommand();
        else if (cmd === "/clear") requestClear();
        else openSettings.current?.();
      }).then(
        (fx) => {
          fx.interactive.catch(() => {});
          if (mine !== run) return fx.abort();
          fxRef.current = fx;
          void fx.exited.then((code) => { if (mine === run) { setExit(code); terminalIdle(); } });
          void fx.interactive.then(() => { if (mine !== run) return; setHandoff(false); if (activeRef.current) term.focus(); }, () => setHandoff(false));
        },
        (err) => {
          if (mine !== run) return;
          term.write(`\r\n\x1b[31mfx could not start: ${String(err?.message ?? err)}\x1b[0m\r\n`);
          setExit(1);
          setHandoff(false);
        },
      );
    };
    boot.current = start;
    start();
    // A turn fx finished goes to the Chat; a restart that waited for it can run now.
    const off = onSessionCommit((project, _id, bytes) => {
      const done = finishedHistory(bytes) !== null;
      turning.current = !done;
      if (!done) return terminalStep(project, bytes);
      void fromTerminal(project, bytes);
      if (pending.current && !activeRef.current) start();
    });
    return () => {
      off();
      run++;
      boot.current = null;
      fxRef.current?.abort();
      fxRef.current = null;
    };
  }, []);

  /** Restarts fx now if no one is looking at it, or once its tab is hidden. */
  const restart = useCallback(() => {
    if (!boot.current) return;
    if (!activeRef.current && !turning.current) boot.current();
    else pending.current = true;
  }, []);

  // A new model source or another project: fx starts over at once.
  const identity = JSON.stringify([settings.preset, settings.baseUrl, settings.apiKey.trim(), settings.headers, settings.model.trim(), projectId, projectRev]);
  const lastIdentity = useRef(identity);
  useEffect(() => {
    if (lastIdentity.current === identity) return;
    lastIdentity.current = identity;
    boot.current?.();
  }, [identity]);

  // The Chat changed the conversation: fx reopens on it, out of sight. After a turn the tab
  // showed as it ran, fx reopens at once, even in view: the mirror covers it until fx is ready.
  useEffect(() => { if (busy) mirrored.current = true; }, [busy]);
  const lastRev = useRef(fxRev);
  useEffect(() => {
    if (lastRev.current === fxRev) return;
    lastRev.current = fxRev;
    if (mirrored.current && !turning.current && boot.current) {
      mirrored.current = false;
      setHandoff(true);
      boot.current();
    } else restart();
  }, [fxRev, restart]);
  // fx not ready in a few seconds: show it as it is rather than hold the mirror up.
  useEffect(() => {
    if (!handoff) return;
    const t = setTimeout(() => setHandoff(false), 8000);
    return () => clearTimeout(t);
  }, [handoff]);

  useEffect(() => {
    if (active) requestAnimationFrame(() => termRef.current?.focus());
    // The tab was left with a restart waiting: run it now, while it is hidden.
    else if (pending.current && !turning.current) boot.current?.();
  }, [active]);

  if (!terminalSupported())
    return <Notice title="This browser can't run fx" body="fx runs as WebAssembly with JSPI, which needs a recent Chrome." />;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* fx's checklist (its `todos` command, src/ui/fxCommands.ts), above the terminal. */}
      <TodoCard running={fxTurn} className="mx-3 mt-2 mb-0 shrink-0" />
      <div
        className="relative min-h-0 flex-1"
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
        onDrop={(e) => { if (takeFiles(e.dataTransfer.files)) e.preventDefault(); }}
        onPasteCapture={(e) => { if (e.clipboardData.files.length && takeFiles(e.clipboardData.files)) { e.preventDefault(); e.stopPropagation(); } }}
      >
        {projectId !== null && <XTerm onReady={onReady} onResize={() => fxRef.current?.resize()} />}
        <FxMirror shown={busy || handoff} />
        {note && <div className="absolute top-2 right-3 rounded-md border bg-background/95 px-2.5 py-1 text-xs text-muted-foreground shadow-sm" role="status">{note}</div>}
        {exit !== null && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-2.5 text-xs backdrop-blur">
            <span className="text-muted-foreground">fx exited{exit ? ` with code ${exit}` : ""}.</span>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={() => boot.current?.()}>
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
