// The left pane's CLI tab (in fx's place while a CLI is the harness): the CLI running on its own
// pty in the project folder, shown in xterm, edge to edge. It starts when the tab is first shown
// and starts again for another project, harness, model or route, or the header's Restart
// (HarnessActions). Before it can run it says what's missing: a key or gateway, or the download.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Terminal } from "@xterm/xterm";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/ui/utils";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useFactory } from "@/ui/factory";
import { CLIS, connectName, isCli, mb, runsOn, type CliId } from "@/harness/catalog";
import { chooseHarness, downloadSize, harnessFor, restartCli, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli } from "@/harness/install";
import { routeFor, startCli, startModel } from "@/harness/launch";
import { XTerm } from "../XTerm";
import { HarnessWaiting } from "./HarnessWaiting";
import { HarnessRequests } from "./HarnessRequests";

export function HarnessPane({ active, onOpenSettings }: { active: boolean; onOpenSettings: () => void }) {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  const linuxReady = useFactory((f) => f.linuxReady);
  useFactory((f) => f.settings); // a key added in Settings shows here at once
  const id = harnessFor(s, projectId);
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
  // Linux hasn't been asked yet, or can't download it yet. Both states render HarnessWaiting, so its picture carries on.
  if (s.installed[id] === undefined || (!s.installed[id] && !linuxReady))
    return <HarnessWaiting phase="boot" title="Starting Linux" body={`${c.name} opens once it’s running.`}>{back}</HarnessWaiting>;
  if (!s.installed[id]) {
    const dl = s.download?.id === id ? s.download : null;
    return (
      <HarnessWaiting phase={dl ? "load" : "idle"} progress={dl ? dl.bytes / dl.total : 0} title={dl ? `Downloading ${c.name}` : `${c.name} isn’t downloaded yet`} body={`${mb(downloadSize(id))}, once per browser. Every project uses the same copy.`}>
        <div className="flex gap-2">
          <Button size="sm" disabled={!!s.download} onClick={() => void installCli(id)}>
            {dl ? `Downloading… ${Math.round((dl.bytes / dl.total) * 100)}%` : "Download"}
          </Button>
          {back}
        </div>
      </HarnessWaiting>
    );
  }
  if (!seen) return null;
  return <Session key={`${projectId}:${id}:${startModel(id)}:${route.label}:${s.run}`} id={id} active={active} />;
}

function Session({ id, active }: { id: CliId; active: boolean }) {
  const c = CLIS[id];
  const [exit, setExit] = useState<string | null>(null);
  // The picture lies over the terminal until the CLI prints something to see, then fades out.
  const [shown, setShown] = useState(false);
  const [faded, setFaded] = useState(false);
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
      const text = new TextDecoder();
      let waiting = true;
      void (async () => {
        for (;;) {
          const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
          if (done || gone) break;
          if (!value) continue;
          term.write(new Uint8Array(value));
          // Escape codes alone (clearing the screen, moving the cursor) don't count as shown.
          if (waiting && /[^\s]/.test(text.decode(value, { stream: true }).replace(ESCAPES, ""))) { waiting = false; setShown(true); }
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
      <div className="relative min-h-0 flex-1">
        <XTerm trueColors onReady={onReady} onResize={() => resize.current?.()} />
        {!faded && (
          <div
            className={cn("pointer-events-none absolute inset-0 bg-term transition-opacity duration-300", (shown || exit !== null) && "opacity-0")}
            onTransitionEnd={() => setFaded(true)}
          >
            <HarnessWaiting phase="start" title={`Starting ${c.name}`} />
          </div>
        )}
        {exit !== null && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-2.5 text-xs backdrop-blur">
            <span className="text-muted-foreground">{exit}</span>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs" onClick={restartCli}><RotateCw className="size-3" /> Start again</Button>
          </div>
        )}
      </div>
      <HarnessRequests />
    </div>
  );
}

// CSI and OSC sequences and lone two-byte escapes.
// oxlint-disable-next-line no-control-regex -- matching terminal escapes is the point
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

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
