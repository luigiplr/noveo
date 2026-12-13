import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, Loader2, RotateCw, X } from "lucide-react";
import { BootLogView } from "./BootLog";
import { Button } from "@/components/ui/button";
import { attachPreview, clearNotice, reload, useFactory, type BootStep } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useElapsed, useSeconds } from "./useElapsed";

/** The app's preview: the iframe the Service Worker serves, the agent's cursor, and the states around them. */
export function PreviewPane() {
  const pane = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const phase = useFactory((s) => s.phase);
  const loaded = useFactory((s) => s.frame.loaded);
  const blank = useFactory((s) => s.frame.blank);
  const busy = useFactory((s) => s.busy);
  const buildError = useFactory((s) => s.buildError);
  const viewing = useFactory((s) => s.viewing);

  useEffect(() => {
    const f = frame.current!;
    attachPreview(pane.current!, f);
    // Keys pressed in the app don't reach this page: pass on the pane shortcuts.
    const forward = () => {
      try {
        f.contentWindow?.addEventListener("keydown", (e) => {
          const pane = (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f";
          if (!pane && e.key !== "Escape") return;
          if (pane) e.preventDefault();
          window.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }));
        }, true);
      } catch {}
    };
    f.addEventListener("load", forward);
    return () => f.removeEventListener("load", forward);
  }, []);

  let overlay: React.ReactNode = null;
  if (phase === "booting" || (phase === "ready" && !loaded)) overlay = <Booting />;
  else if (phase === "error") overlay = <BootFailed />;
  else if (buildError) overlay = <BuildFailed errors={buildError} busy={busy} />;
  else if (blank && busy) overlay = <Working />;
  else if (blank) overlay = <EmptyPage viewing={viewing} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TurboBanner />
      <Notice />
      <div ref={pane} id="preview-pane" className="relative min-h-0 flex-1 overflow-hidden bg-background">
        <iframe id="preview" ref={frame} title="App preview" className="absolute inset-0 size-full border-0 bg-white" />
        {overlay && <div className="absolute inset-0 z-10 bg-background">{overlay}</div>}
      </div>
    </div>
  );
}

/** While next dev --turbopack does its first compile, the Instant lane shows the app. */
function TurboBanner() {
  const linuxReady = useFactory((s) => s.linuxReady);
  const turboReady = useFactory((s) => s.turboReady);
  const startedAt = useFactory((s) => s.turboStartedAt);
  const phase = useFactory((s) => s.phase);
  const secs = useSeconds(startedAt);
  if (!linuxReady || turboReady || phase !== "ready" || startedAt === null) return null;
  // A first compile takes about 30 s; the bar eases toward the end and waits there.
  const pct = Math.min(94, (1 - Math.exp(-secs / 22)) * 100);
  return (
    <div className="relative border-b bg-surface">
      <div className="flex items-center gap-2.5 px-4 py-2 text-xs">
        <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        <span className="font-medium">Starting Next.js…</span>
        <span className="truncate text-muted-foreground">Showing the instant preview until it's ready.</span>
        <span className="ml-auto font-mono text-muted-foreground tabular-nums">{Math.floor(secs)} s</span>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-px bg-border">
        <div className="h-px bg-foreground/50 transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Notice() {
  const notice = useFactory((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(clearNotice, 4000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice) return null;
  return (
    <div className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">{notice}</span>
      <button onClick={clearNotice} className="rounded p-0.5 hover:bg-accent" aria-label="Dismiss"><X className="size-3.5" /></button>
    </div>
  );
}

function Center({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid size-full place-items-center overflow-auto p-8", className)}>{children}</div>;
}

function Booting() {
  const steps = useFactory((s) => s.steps);
  const [t0] = useState(() => Date.now());
  const elapsed = useElapsed(t0);
  const [log, setLog] = useState(false);
  return (
    <Center>
      <div className="w-full max-w-md">
        <div className="flex items-baseline">
          <p className="text-[15px] font-medium tracking-tight">Starting Linux…</p>
          <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{elapsed}</span>
        </div>
        <ol className="mt-5 space-y-3">
          {steps.filter((s) => s.id !== "turbo").map((s) => <StepRow key={s.id} step={s} />)}
        </ol>
        <LogToggle open={log} onToggle={() => setLog((o) => !o)} />
      </div>
    </Center>
  );
}

function LogToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="mt-6">
      <button onClick={onToggle} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} /> {open ? "Hide boot log" : "Show boot log"}
      </button>
      {open && <BootLogView compact className="mt-2 h-64 overflow-hidden rounded-md border" />}
    </div>
  );
}

function StepRow({ step }: { step: BootStep }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
        {step.state === "done" && <Check className="size-3.5 text-ok" />}
        {step.state === "active" && <Loader2 className="size-3.5 animate-spin text-foreground" />}
        {step.state === "pending" && <span className="size-1.5 rounded-full bg-border" />}
        {step.state === "error" && <CircleAlert className="size-3.5 text-destructive" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cn("text-[13px]", step.state === "pending" ? "text-muted-foreground" : "text-foreground")}>{step.label}</span>
          {step.ms !== undefined && <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{fmtMs(step.ms)}</span>}
        </div>
      </div>
    </li>
  );
}

const fmtMs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function BootFailed() {
  const error = useFactory((s) => s.error);
  const steps = useFactory((s) => s.steps);
  const [log, setLog] = useState(true);
  return (
    <Center>
      <div className="w-full max-w-md">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-destructive" />
          <p className="text-[15px] font-medium tracking-tight">Linux didn't start</p>
        </div>
        <pre className="mt-3 rounded-md border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">{error}</pre>
        <ol className="mt-5 space-y-3">{steps.filter((s) => s.id !== "turbo").map((s) => <StepRow key={s.id} step={s} />)}</ol>
        <LogToggle open={log} onToggle={() => setLog((o) => !o)} />
        <Button className="mt-6" size="sm" variant="outline" onClick={() => location.reload()}>
          <RotateCw className="size-3.5" /> Reload the page
        </Button>
      </div>
    </Center>
  );
}

function BuildFailed({ errors, busy }: { errors: string; busy: boolean }) {
  const lane = useFactory((s) => s.lane);
  const [first, ...rest] = errors.trim().split("\n");
  return (
    <Center className="items-start pt-14">
      <div className="w-full max-w-2xl">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-destructive" />
          <p className="text-[15px] font-medium tracking-tight">Build error</p>
          <span className="ml-auto text-xs text-muted-foreground">{lane === "turbo" ? "Turbopack" : "Instant"}</span>
        </div>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {busy ? "The agent sees it too." : "Ask the agent to fix it, or edit the file in Files."}
        </p>
        <div className="mt-4 overflow-hidden rounded-lg border">
          <div className="border-b bg-destructive/5 px-4 py-2.5 font-mono text-[12.5px] text-destructive">{first}</div>
          {rest.length > 0 && (
            <pre className="max-h-[50vh] overflow-auto bg-surface px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{rest.join("\n")}</pre>
          )}
        </div>
        <Button className="mt-4" size="sm" variant="outline" onClick={reload}>
          <RotateCw className="size-3.5" /> Rebuild
        </Button>
      </div>
    </Center>
  );
}

/** The agent is at work and the page shows nothing yet: a calm outline of a page, and what it is doing. */
function Working() {
  const activity = useFactory((s) => s.activity);
  const started = useFactory((s) => s.turnStartedAt);
  const elapsed = useElapsed(started);
  return (
    <div className="flex size-full flex-col">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-10 pt-12">
        <div className="flex items-center gap-3">
          <div className="shimmer size-7 rounded-md" />
          <div className="shimmer h-3 w-24 rounded" />
          <div className="ml-auto flex gap-2">
            <div className="shimmer h-3 w-12 rounded" />
            <div className="shimmer h-3 w-12 rounded" />
            <div className="shimmer h-3 w-12 rounded" />
          </div>
        </div>
        <div className="mt-14 space-y-3">
          <div className="shimmer h-7 w-2/3 rounded-md" />
          <div className="shimmer h-7 w-1/2 rounded-md" />
          <div className="shimmer mt-5 h-3 w-5/6 rounded" />
          <div className="shimmer h-3 w-3/5 rounded" />
        </div>
        <div className="mt-10 grid grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2.5 rounded-lg border p-4">
              <div className="shimmer h-16 rounded-md" />
              <div className="shimmer h-3 w-3/4 rounded" />
              <div className="shimmer h-3 w-1/2 rounded" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2.5 border-t px-5 py-3 text-xs">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-agent/60" />
          <span className="relative inline-flex size-2 rounded-full bg-agent" />
        </span>
        <span className="text-foreground">Building…</span>
        <span className="truncate text-muted-foreground">{activity ? `· ${activity}` : ""}</span>
        <span className="ml-auto font-mono text-muted-foreground tabular-nums">{elapsed}</span>
      </div>
    </div>
  );
}

function EmptyPage({ viewing }: { viewing: number | null }) {
  const route = useFactory((s) => s.route);
  return (
    <Center>
      <div className="max-w-xs text-center">
        <div className="mx-auto mb-4 grid h-20 w-28 place-items-center rounded-lg border border-dashed">
          <div className="space-y-1.5">
            <div className="h-1.5 w-12 rounded-full bg-border" />
            <div className="h-1.5 w-8 rounded-full bg-border" />
          </div>
        </div>
        <p className="text-[13.5px] font-medium">{route === "/" ? "This page is empty" : `${route} is empty`}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          {viewing !== null ? `Version ${viewing} shows nothing here.` : "Describe what it should be, and the agent builds it here."}
        </p>
        <Button className="mt-4" size="sm" variant="ghost" onClick={reload}>
          <RotateCw className="size-3.5" /> Reload
        </Button>
      </div>
    </Center>
  );
}
