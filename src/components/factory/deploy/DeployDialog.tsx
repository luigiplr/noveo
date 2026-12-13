import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, Copy, ExternalLink, Loader2, Rocket, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { blockedProviders, cancelDeploy, nameFor, offered, PROVIDERS, resetDeploy, runDeploy, useDeployRun, type ProviderId } from "@/deploy";
import { fixtureMode } from "@/deploy/fixtures";
import { slug } from "@/deploy/source";
import { projectPrefs } from "@/deploy/store";
import type { DeployRecord, LogLine, ProjectDeployPrefs } from "@/deploy/types";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ConnectedRow, ConnectForm, useCredential } from "./Connect";
import { LaunchBand } from "./LaunchBand";
import { Logo } from "./Logo";

function ago(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** Where the name ends up. */
function hostOf(p: ProviderId, name: string) {
  if (p === "vercel") return `${name}.vercel.app`;
  if (p === "cloudflare") return `${name}.<subdomain>.workers.dev`;
  if (p === "railway") return `${name}-production.up.railway.app`;
  return `${name}.zip`;
}

function usePrefs(projectId: string, rev: unknown) {
  const [prefs, setPrefs] = useState<ProjectDeployPrefs | null>(null);
  useEffect(() => {
    let live = true;
    void projectPrefs.get(projectId).then((p) => live && setPrefs(p));
    return () => { live = false; };
  }, [projectId, rev]);
  return prefs;
}

export function DeployDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const projects = useFactory((s) => s.projects);
  const projectId = useFactory((s) => s.projectId);
  const linuxReady = useFactory((s) => s.linuxReady);
  const projectName = projects.find((p) => p.id === projectId)?.name ?? "My app";
  const pid = projectId ?? "default";

  const status = useDeployRun((s) => s.status);
  const runProvider = useDeployRun((s) => s.provider);
  const runProject = useDeployRun((s) => s.projectId);
  const prefs = usePrefs(pid, status);

  const [target, setTarget] = useState<ProviderId>("vercel");
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open || !prefs) return;
    if (status === "running" && runProvider) { setTarget(runProvider); return; }
    const t = prefs.target && offered().includes(prefs.target) ? prefs.target : "vercel";
    setTarget(t);
    setName(prefs.names[t] ?? nameFor(t, projectName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefs?.target, pid]);

  const choose = (t: ProviderId) => {
    if (status === "running") return;
    setTarget(t);
    setName(prefs?.names[t] ?? nameFor(t, projectName));
    if (status !== "idle") resetDeploy();
  };

  const cred = useCredential(target === "zip" ? "vercel" : target);
  const connected = target === "zip" || !!cred;
  const last = prefs?.last[target];
  const cleanName = slug(name || projectName, target === "cloudflare" ? 54 : 58);
  const fixture = fixtureMode();
  const showRun = status !== "idle" && runProvider === target && runProject === pid;
  const running = status === "running";
  const waitingLinux = !fixture && !linuxReady;
  const zipDone = showRun && status === "done" && target === "zip";
  const mode = !showRun || zipDone ? "idle" : running ? "launch" : status === "done" ? "done" : "error";

  const deploy = () => {
    if (running || !connected || waitingLinux) return;
    setName(cleanName);
    void runDeploy(target, { projectId: pid, projectName, name: cleanName });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[540px]">
        {open && <LaunchBand provider={target} mode={mode} className="h-32 sm:h-40" />}

        <div className="max-h-[calc(85vh-10rem)] space-y-4 overflow-y-auto px-5 pb-5 sm:px-6">
          <DialogHeader className="flex-row items-center gap-2 space-y-0 text-left">
            <DialogTitle className="text-[15px]">Deploy</DialogTitle>
            <span className="max-w-48 truncate rounded-md bg-muted px-1.5 py-0.5 text-[12px] text-muted-foreground">{projectName}</span>
            {fixture && <span className="rounded-md bg-warn/15 px-1.5 py-0.5 text-[11px] text-foreground">fixture</span>}
            <DialogDescription className="sr-only">To your own account.</DialogDescription>
          </DialogHeader>

          <div role="radiogroup" aria-label="Target" className={cn("grid gap-1.5", offered().length > 2 ? "grid-cols-4" : "grid-cols-2")}>
            {offered().map((p) => {
              const on = target === p;
              return (
                <button
                  key={p}
                  role="radio"
                  aria-checked={on}
                  aria-label={PROVIDERS[p].label}
                  disabled={running && !on}
                  onClick={() => choose(p)}
                  className={cn(
                    "relative flex flex-col items-center gap-1.5 rounded-lg border px-1 pt-3 pb-2.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40",
                    on ? "border-foreground/30 bg-accent/70" : "border-border/70 text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                  )}
                >
                  <Logo provider={p} className={cn("size-[18px]", on && "text-foreground")} />
                  <span className={cn("text-[12.5px] font-medium", on && "text-foreground")}>{PROVIDERS[p].label}</span>
                  <span className="hidden text-[11px] leading-none text-muted-foreground sm:block">{PROVIDERS[p].blurb}</span>
                  <TargetDot provider={p} last={prefs?.last[p]} />
                </button>
              );
            })}
          </div>

          {blockedProviders().length > 0 && (
            <p className="-mt-2 text-[11.5px] text-muted-foreground">
              {blockedProviders().map((p) => PROVIDERS[p].label).join(" and ")} don't accept deploys from a browser tab yet.
            </p>
          )}

          {showRun && !zipDone ? (
            <RunPanel />
          ) : (
            <>
              {target !== "zip" && (cred === undefined ? null : cred ? <ConnectedRow provider={target} cred={cred} /> : <ConnectForm provider={target} />)}
              {connected && (
                <div className="flex h-9 items-center rounded-md border bg-background pr-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30">
                  <Input
                    aria-label="Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => name && setName(cleanName)}
                    onKeyDown={(e) => e.key === "Enter" && deploy()}
                    spellCheck={false}
                    className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-[12.5px] shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                  <span className="shrink-0 truncate font-mono text-[11.5px] text-muted-foreground">{hostOf(target, cleanName).slice(cleanName.length)}</span>
                </div>
              )}
              {last && <LastDeploy rec={last} />}
              {zipDone && <p className="text-center text-xs text-muted-foreground">Saved {cleanName}.zip</p>}
            </>
          )}
        </div>

        <DialogFooter className="flex-row justify-end gap-2 border-t px-5 py-3 sm:px-6">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{running ? "Hide" : "Close"}</Button>
          {running && showRun ? (
            <Button variant="outline" onClick={cancelDeploy}><Square className="size-3 fill-current" /> Stop</Button>
          ) : (
            <Button onClick={deploy} disabled={!connected || waitingLinux || (running && !showRun)}>
              {waitingLinux ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
              {waitingLinux ? "Starting Linux…" : target === "zip" ? "Download" : showRun && status === "done" ? "Deploy again" : showRun && status === "error" ? "Try again" : "Deploy"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TargetDot({ provider, last }: { provider: ProviderId; last?: DeployRecord }) {
  const status = useDeployRun((s) => (s.provider === provider ? s.status : "idle"));
  if (status === "running") return <Loader2 className="absolute top-1.5 right-1.5 size-3 animate-spin text-agent" />;
  if (last) return <span className="absolute top-2 right-2 size-1.5 rounded-full bg-ok" title={`Live, ${ago(last.at)}`} />;
  return null;
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-md bg-warn/10 px-3 py-2 text-xs">
      <CircleAlert className="size-3.5 shrink-0 text-warn" />
      {children}
    </p>
  );
}

function LastDeploy({ rec }: { rec: DeployRecord }) {
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <span className="size-1.5 shrink-0 rounded-full bg-ok" />
      <a href={rec.url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-mono text-foreground underline-offset-2 hover:underline">
        {rec.url.replace(/^https:\/\//, "")}
      </a>
      <span className="shrink-0 text-muted-foreground">{ago(rec.at)}</span>
      <CopyButton text={rec.url} />
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size={label ? "default" : "icon-xs"}
      variant={label ? "outline" : "ghost"}
      aria-label="Copy link"
      className={cn(!label && "text-muted-foreground")}
      onClick={() => void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}
    >
      {done ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      {label && (done ? "Copied" : label)}
    </Button>
  );
}

/** A run: phase and progress (the log on demand), then the URL, or what went wrong. */
function RunPanel() {
  const status = useDeployRun((s) => s.status);
  const lines = useDeployRun((s) => s.lines);
  const phase = useDeployRun((s) => s.phase);
  const fraction = useDeployRun((s) => s.fraction);
  const startedAt = useDeployRun((s) => s.startedAt);
  const result = useDeployRun((s) => s.result);
  const error = useDeployRun((s) => s.error);
  const [showLog, setShowLog] = useState(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (status !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [status]);
  useEffect(() => { if (status === "error") setShowLog(true); }, [status]);
  const end = status === "running" ? now : (startedAt ?? now) + (lines.at(-1)?.t ?? 0);
  const elapsed = startedAt ? Math.round((end - startedAt) / 1000) : 0;
  const lastLine = [...lines].reverse().find((l) => l.level !== "step")?.text ?? "";

  return (
    <div className="space-y-3">
      {status === "done" && result && (
        <div className="flex flex-col items-center gap-3 py-1 text-center">
          <div className="text-[12px] text-muted-foreground">Live in {elapsed} s</div>
          <a href={result.url} target="_blank" rel="noreferrer" className="max-w-full truncate font-mono text-[17px] font-medium tracking-tight underline-offset-4 hover:underline sm:text-[19px]">
            {result.url.replace(/^https:\/\//, "")}
          </a>
          <div className="flex gap-2">
            <CopyButton text={result.url} label="Copy" />
            <Button asChild>
              <a href={result.url} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Open</a>
            </Button>
          </div>
        </div>
      )}

      {status === "error" && error && (
        <div className="space-y-0.5 text-center text-[13px]">
          <p className="text-destructive">{error.message}</p>
          {error.hint && <p className="text-xs break-words text-muted-foreground"><Linkified text={error.hint} /></p>}
        </div>
      )}

      {status === "running" && (
        <div className="space-y-2">
          <div className="flex items-baseline gap-2 text-[13px]">
            <span className="shrink-0 font-medium">{phase || "Working"}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted-foreground">{lastLine}</span>
            <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{elapsed} s</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            {fraction === null ? (
              <>
                <style>{"@keyframes v0id-deploy-slide{from{transform:translateX(-100%)}to{transform:translateX(260%)}}@media (prefers-reduced-motion:reduce){.v0id-deploy-slide{animation:none!important;width:100%!important;opacity:.4}}"}</style>
                <div className="v0id-deploy-slide h-full w-2/5 rounded-full bg-agent" style={{ animation: "v0id-deploy-slide 1.3s cubic-bezier(.4,0,.2,1) infinite" }} />
              </>
            ) : (
              <div className="h-full rounded-full bg-agent transition-[width] duration-300" style={{ width: `${Math.max(4, Math.round(fraction * 100))}%` }} />
            )}
          </div>
        </div>
      )}

      <div>
        <button onClick={() => setShowLog((s) => !s)} className="flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
          <ChevronDown className={cn("size-3.5 transition-transform", !showLog && "-rotate-90")} />
          Log
          <span className="tabular-nums opacity-60">{lines.length}</span>
        </button>
        {showLog && <LogView lines={lines} />}
      </div>
    </div>
  );
}

const TONE: Record<LogLine["level"], string> = {
  info: "text-foreground/80",
  step: "text-foreground",
  build: "text-muted-foreground",
  warn: "text-warn",
  error: "text-destructive",
  ok: "text-ok",
};

function LogView({ lines }: { lines: LogLine[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);
  return (
    <div
      ref={ref}
      onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
      className="mt-2 h-44 overflow-y-auto rounded-lg border bg-term-bg px-3 py-2 font-mono text-[11px] leading-[1.6]"
    >
      {lines.slice(-1500).map((l, i) => (
        <div key={i} className="flex gap-3">
          <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground/50 select-none">{(l.t / 1000).toFixed(1)}</span>
          <span className={cn("min-w-0 break-words whitespace-pre-wrap", TONE[l.level])}>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Text with its URLs as links (a provider's "full log" link in an error hint). */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https:\/\/\S+)/).map((part, i) =>
        part.startsWith("https://") ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">{part.replace(/^https:\/\//, "")}</a>
        ) : (
          part
        ),
      )}
    </>
  );
}
