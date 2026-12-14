// The composer's harness switch (fx by default; Claude Code or Codex in this project's Linux):
// harnesses on the left, the chosen one's models on the right. A CLI that works with a provider
// that isn't connected, or isn't downloaded yet, says so where its models would be, and its
// download runs in the background (HarnessDownload shows it above the composer).
import { useEffect, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/ui/utils";
import { useFactory } from "@/ui/factory";
import { CLIS, HARNESSES, harnessName, isCli, mb, providerNote, type HarnessId } from "@/harness/catalog";
import { chooseHarness, chooseModel, harnessFor, modelFor, showHarness, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli } from "@/harness/install";
import { connectName, providerReady } from "@/harness/launch";
import { HarnessMark } from "./HarnessMark";

export function HarnessPicker({ onOpenSettings }: { onOpenSettings: () => void }) {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  useFactory((f) => f.settings); // a key added in Settings shows here at once
  const current = harnessFor(s, projectId);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<HarnessId>(current);

  const pick = (id: HarnessId, model?: string) => {
    if (isCli(id) && model !== undefined) chooseModel(id, model);
    setOpen(false);
    if (id === current) { if (isCli(id)) showHarness(); return; }
    const from = current;
    chooseHarness(projectId, id);
    if (isCli(id)) showHarness();
    toast(`Switched to ${harnessName(id)} for this project`, { action: { label: "Undo", onClick: () => chooseHarness(projectId, from) } });
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setView(current); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground hover:text-foreground" aria-label={`Harness: ${harnessName(current)}`}>
          <HarnessMark id={current} size="sm" />
          <span className="max-w-24 truncate">{harnessName(current)}</span>
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-[min(32rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0 max-sm:flex-col">
        <div role="radiogroup" aria-label="Harness" className="flex shrink-0 flex-col gap-0.5 border-r bg-surface p-1.5 sm:w-44 max-sm:border-r-0 max-sm:border-b">
          <div className="px-2 pt-1 pb-1.5 text-2xs text-muted-foreground">Harness</div>
          {HARNESSES.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={view === id}
              onClick={() => setView(id)}
              className={cn("flex min-h-10 items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50", view === id ? "bg-accent" : "hover:bg-accent/60")}
            >
              <HarnessMark id={id} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui font-medium">{harnessName(id)}</span>
                <span className="block truncate text-2xs text-muted-foreground">{providerNote(id)}</span>
              </span>
              {id === current && <StatusDot tone="agent" label="In use" />}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 p-1.5">
          {view === "fx" ? (
            <>
              <div className="px-2 pt-1 pb-1.5 text-2xs text-muted-foreground">fx</div>
              <p className="px-2 text-xs text-muted-foreground">Works with every provider you’ve connected. Pick its model with the model menu next to this.</p>
              <span className="flex-1" />
              <Button size="sm" variant={current === "fx" ? "ghost" : "default"} className="m-1 self-start" disabled={current === "fx"} onClick={() => pick("fx")}>
                {current === "fx" ? "In use" : "Use fx"}
              </Button>
            </>
          ) : (
            <CliModels id={view} current={current} installed={!!s.installed[view]} downloading={s.download?.id === view} busy={!!s.download} model={modelFor(s, view)} onPick={(m) => pick(view, m)} onConnect={() => { setOpen(false); onOpenSettings(); }} onDownload={() => { setOpen(false); void installCli(view); }} />
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CliModels({ id, current, installed, downloading, busy, model, onPick, onConnect, onDownload }: {
  id: Exclude<HarnessId, "fx">; current: HarnessId; installed: boolean; downloading: boolean; busy: boolean; model: string;
  onPick: (model: string) => void; onConnect: () => void; onDownload: () => void;
}) {
  const c = CLIS[id];
  const connected = providerReady(id);
  const blocked = !connected || !installed;
  const who = connectName(id);
  return (
    <>
      <div className="px-2 pt-1 pb-1.5 text-2xs text-muted-foreground">{c.name} models</div>
      <div className="mx-1 mb-1 flex items-center gap-2 rounded-md bg-muted/60 px-2.5 py-2 text-xs">
        <StatusDot tone={connected ? "ok" : "warn"} />
        <span className="flex-1">{c.provider ? `${c.name} works only with ${who} models.` : `${c.name} works with any provider you’ve connected.`}</span>
        {connected && <span className="text-ok-text">Connected</span>}
      </div>
      {!connected ? (
        <Card title={`Connect ${who} to use ${c.name}`} body={c.provider ? `Add a ${who} key in Settings. ${c.name} can’t use your other providers.` : `Add an API key in Settings. Sign-ins don’t carry over to ${c.name}.`}>
          <Button size="sm" onClick={onConnect}>Connect {who}</Button>
        </Card>
      ) : !installed && (
        <Card title={downloading ? `Downloading ${c.name}…` : `Download ${c.name} first`} body={`${mb(c.download)}, once per browser. Keys go in when it starts and stay off the Linux disk.`}>
          <Button size="sm" disabled={busy} onClick={onDownload}>{downloading ? "Downloading…" : "Download in background"}</Button>
          {!busy && <span className="text-2xs text-muted-foreground">Keep working with fx. We’ll tell you when it’s ready.</span>}
        </Card>
      )}
      {c.models.map((m) => {
        const on = current === id && model === m.id;
        return (
          <button
            key={m.id || "default"}
            type="button"
            disabled={blocked}
            onClick={() => onPick(m.id)}
            className={cn("flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45", on ? "bg-accent" : "enabled:hover:bg-accent/60")}
          >
            <span className="min-w-0 flex-1">
              <span className={cn("block text-ui", on && "font-medium")}>{m.label}</span>
              <span className="block text-2xs text-muted-foreground">{m.note}</span>
            </span>
            {on && <Check className="size-3.5" aria-label="In use" />}
          </button>
        );
      })}
      <span className="flex-1" />
      <p className="mx-1 mt-1 border-t px-1 pt-2 pb-1 text-2xs text-muted-foreground">{c.name} keeps its own chat in this project. Your fx chat stays where it is.</p>
    </>
  );
}

function Card({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="mx-1 mb-1.5 flex flex-col items-start gap-2 rounded-lg border p-3">
      <span className="text-ui font-medium">{title}</span>
      <span className="text-xs text-muted-foreground">{body}</span>
      {children}
    </div>
  );
}
