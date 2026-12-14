// The left pane's CLI tab: the chosen CLI (Claude Code or Codex) running on its own pty in the
// project folder, shown in xterm. It starts when the tab is first shown and starts again for
// another project, harness or model. Before it can run it says what's missing: the provider's
// key, or the download.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Terminal } from "@xterm/xterm";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { StatusDot } from "@/components/ui/status-dot";
import { useFactory } from "@/ui/factory";
import { CLIS, isCli, mb, type CliId } from "@/harness/catalog";
import { harnessFor, modelFor, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli } from "@/harness/install";
import { connectName, keysLabel, providerReady, startCli } from "@/harness/launch";
import { XTerm } from "../XTerm";

export function HarnessPane({ active, onOpenSettings }: { active: boolean; onOpenSettings: () => void }) {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  const linuxReady = useFactory((f) => f.linuxReady);
  useFactory((f) => f.settings); // a key added in Settings shows here at once
  const id = harnessFor(s, projectId);
  const [run, setRun] = useState(0);
  // Not started until the tab has been shown once: a hidden pane shouldn't spend the CPU.
  const [seen, setSeen] = useState(active);
  if (active && !seen) setSeen(true);
  if (!isCli(id)) return null;
  const c = CLIS[id];

  if (!providerReady(id))
    return (
      <Notice title={`Connect ${connectName(id)} to use ${c.name}`} body={`${c.provider ? `${c.name} works only with ${connectName(id)} models.` : `${c.name} works with any provider you have an API key for.`} The key goes in when ${c.name} starts and stays off the Linux disk.`}>
        <Button size="sm" onClick={onOpenSettings}>Connect {connectName(id)}</Button>
      </Notice>
    );
  if (s.installed[id] === undefined) return null; // Linux hasn't been asked yet
  if (!s.installed[id])
    return (
      <Notice title={`${c.name} isn’t downloaded yet`} body={`${mb(c.download)}, once per browser. Every project uses the same copy.`}>
        <Button size="sm" disabled={!!s.download || !linuxReady} onClick={() => void installCli(id)}>
          {s.download?.id === id ? `Downloading… ${Math.round((s.download.bytes / s.download.total) * 100)}%` : "Download"}
        </Button>
      </Notice>
    );
  if (!seen) return null;
  return <Session key={`${projectId}:${id}:${modelFor(s, id)}:${run}`} id={id} model={modelFor(s, id)} active={active} onRestart={() => setRun((n) => n + 1)} />;
}

function Session({ id, model, active, onRestart }: { id: CliId; model: string; active: boolean; onRestart: () => void }) {
  const c = CLIS[id];
  const [exit, setExit] = useState<string | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const resize = useRef<(() => void) | null>(null);
  const activeRef = useRef(active);

  const onReady = useCallback((term: Terminal) => {
    termRef.current = term;
    let gone = false;
    let close = () => {};
    void startCli(id, model, { cols: term.cols, rows: term.rows }).then((p) => {
      if (gone) return p.close();
      close = p.close;
      resize.current = () => p.resize(term.cols, term.rows);
      const sub = term.onData((d) => p.write(d));
      const reader = p.output.getReader();
      void (async () => {
        for (;;) {
          const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
          if (done || gone) break;
          if (value) term.write(new Uint8Array(value));
        }
        sub.dispose();
        if (!gone) setExit(`${c.name} exited.`);
      })();
      if (activeRef.current) term.focus();
    }, (e: unknown) => {
      if (!gone) setExit(String((e as Error)?.message ?? e));
    });
    return () => { gone = true; resize.current = null; close(); };
  }, [id, model, c.name]);

  useEffect(() => {
    activeRef.current = active;
    if (active) requestAnimationFrame(() => termRef.current?.focus());
  }, [active]);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-term">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3 text-xs text-muted-foreground">
        <StatusDot tone={exit ? "muted" : "ok"} />
        <span className="min-w-0 flex-1 truncate">{c.name}, {keysLabel(id)}</span>
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={onRestart}><RotateCw /> Restart</Button>
      </div>
      <div className="relative min-h-0 flex-1">
        <XTerm onReady={onReady} onResize={() => resize.current?.()} />
        {exit !== null && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-2.5 text-xs backdrop-blur">
            <span className="text-muted-foreground">{exit}</span>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={onRestart}><RotateCw className="size-3" /> Start again</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Notice({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{body}</EmptyDescription>
      </EmptyHeader>
      {children}
    </Empty>
  );
}
