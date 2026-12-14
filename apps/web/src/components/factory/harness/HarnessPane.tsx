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
import { CLIS, isCli, mb, runsOn, type CliId } from "@/harness/catalog";
import { chooseHarness, harnessFor, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli } from "@/harness/install";
import { connectName, routeFor, startCli, startModel } from "@/harness/launch";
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

  const useFx = () => chooseHarness(projectId, "fx");
  const back = <Button size="sm" variant="ghost" onClick={useFx}>Use fx instead</Button>;
  const route = routeFor(id);
  if (!route)
    return (
      <Notice title={`Connect ${connectName(id)} or a gateway to use ${c.name}`} body={`${runsOn(id)} Keys go in when ${c.name} starts and stay off the Linux disk.`}>
        <div className="flex gap-2"><Button size="sm" onClick={onOpenSettings}>Open Settings</Button>{back}</div>
      </Notice>
    );
  if (s.installed[id] === undefined) return null; // Linux hasn't been asked yet
  if (!s.installed[id])
    return (
      <Notice title={`${c.name} isn’t downloaded yet`} body={`${mb(c.download)}, once per browser. Every project uses the same copy.`}>
        <div className="flex gap-2">
          <Button size="sm" disabled={!!s.download || !linuxReady} onClick={() => void installCli(id)}>
            {s.download?.id === id ? `Downloading… ${Math.round((s.download.bytes / s.download.total) * 100)}%` : "Download"}
          </Button>
          {back}
        </div>
      </Notice>
    );
  if (!seen) return null;
  return <Session key={`${projectId}:${id}:${startModel(id)}:${route.label}:${run}`} id={id} label={route.label} active={active} onRestart={() => setRun((n) => n + 1)} onUseFx={useFx} />;
}

function Session({ id, label, active, onRestart, onUseFx }: { id: CliId; label: string; active: boolean; onRestart: () => void; onUseFx: () => void }) {
  const c = CLIS[id];
  const [exit, setExit] = useState<string | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const resize = useRef<(() => void) | null>(null);
  const activeRef = useRef(active);

  const onReady = useCallback((term: Terminal) => {
    termRef.current = term;
    let gone = false;
    let close = () => {};
    void startCli(id, { cols: term.cols, rows: term.rows }).then((p) => {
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
  }, [id, c.name]);

  useEffect(() => {
    activeRef.current = active;
    if (active) requestAnimationFrame(() => termRef.current?.focus());
  }, [active]);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-term">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3 text-xs text-muted-foreground">
        <StatusDot tone={exit ? "muted" : "ok"} />
        <span className="min-w-0 flex-1 truncate">{c.name} on {label}</span>
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={onUseFx}>Use fx</Button>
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
