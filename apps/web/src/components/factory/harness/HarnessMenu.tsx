// The harness half of the composer's model menu (chat/ModelPicker.tsx): a row of harnesses at
// its top (fx by default; Claude Code, Codex, OpenCode or pi in this project's Linux), and, for
// a CLI, its models where fx's would be. A CLI whose provider isn't connected, or that isn't
// downloaded yet, says so there; its download runs in the background (HarnessDownload).
import { useEffect, type ReactNode } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/ui/utils";
import { useFactory } from "@/ui/factory";
import { CLIS, HARNESSES, harnessName, isCli, mb, providerNote, runsOn, type CliId, type HarnessId } from "@/harness/catalog";
import { chooseHarness, chooseModel, harnessFor, showHarness, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli } from "@/harness/install";
import { connectName, modelsFor, routeFor, startModel } from "@/harness/launch";
import { detectGateways } from "@/harness/gateways";
import { HarnessMark } from "./HarnessMark";

/** The open project's harness, and switching it (with a toast to undo). */
export function useHarness() {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  useFactory((f) => f.settings); // a key added in Settings shows at once
  const current = harnessFor(s, projectId);
  const select = (id: HarnessId) => {
    if (id !== current) {
      const from = current;
      chooseHarness(projectId, id);
      toast(`Switched to ${harnessName(id)} for this project`, { action: { label: "Undo", onClick: () => chooseHarness(projectId, from) } });
    }
    if (isCli(id)) showHarness();
  };
  return { s, current, select, model: isCli(current) ? startModel(current) : null };
}

/** The trigger's label for a CLI: "Claude Code · Opus 5.5", or its name alone on its own default. */
export function cliLabel(id: CliId, model: string) {
  const m = modelsFor(id).find((x) => x.id === model);
  return m?.id ? `${CLIS[id].name} · ${m.label}` : CLIS[id].name;
}

/** The harnesses, as a row of tabs at the top of the menu. */
export function HarnessTabs({ view, current, onView }: { view: HarnessId; current: HarnessId; onView: (id: HarnessId) => void }) {
  return (
    <div role="tablist" aria-label="Harness" className="flex gap-1 overflow-x-auto border-b p-1.5">
      {HARNESSES.map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          title={providerNote(id)}
          onClick={() => onView(id)}
          className={cn("group flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50", view === id ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}
        >
          <HarnessMark id={id} size="sm" on={view === id} className="bg-transparent" />
          {harnessName(id)}
          {id === current && <StatusDot tone="agent" label="In use" />}
        </button>
      ))}
    </div>
  );
}

/** A CLI's side of the menu: whether it can run, then its models. */
export function CliPanel({ id, current, onPick, onOpenSettings }: { id: CliId; current: HarnessId; onPick: (model: string) => void; onOpenSettings: () => void }) {
  const s = useHarnessState();
  useEffect(() => { void detectGateways(); }, []); // a gateway connected since shows here
  const c = CLIS[id];
  const who = connectName(id);
  const route = routeFor(id);
  const installed = !!s.installed[id];
  const downloading = s.download?.id === id;
  const blocked = !route || !installed;
  const models = modelsFor(id);
  const model = startModel(id);
  return (
    <div className="flex min-h-56 flex-col gap-0.5 p-1.5">
      <div className="mx-1 mb-1 flex items-start gap-2 rounded-md bg-muted/60 px-2.5 py-2 text-xs">
        <StatusDot tone={route ? "ok" : "warn"} className="mt-1" />
        <span className="flex-1">{route ? `Runs on ${route.label}.` : runsOn(id)}</span>
      </div>
      {!route ? (
        <Card title={`Connect ${who} or a gateway`} body={c.provider ? `Add an ${who} key, or connect Tailscale Aperture or Vercel AI Gateway with ${who} models, in Settings.` : "Add an API key or connect a gateway in Settings. Sign-ins don’t carry over to it."}>
          <Button size="sm" onClick={onOpenSettings}>Open Settings</Button>
        </Card>
      ) : !installed && (
        <Card title={downloading ? `Downloading ${c.name}…` : `Download ${c.name} first`} body={`${mb(c.download)}, once per browser. Keys go in when it starts and stay off the Linux disk.`}>
          <Button size="sm" disabled={!!s.download} onClick={() => void installCli(id)}>{downloading ? "Downloading…" : "Download in background"}</Button>
          {!s.download && <span className="text-2xs text-muted-foreground">Keep working with fx. We’ll tell you when it’s ready.</span>}
        </Card>
      )}
      {models.map((m) => {
        const on = current === id && model === m.id;
        return (
          <button
            key={m.id || "default"}
            type="button"
            disabled={blocked}
            onClick={() => { chooseModel(id, m.id); onPick(m.id); }}
            className={cn("flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-45", on ? "bg-accent" : "enabled:hover:bg-accent/60")}
          >
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate text-ui", on && "font-medium")}>{m.label}</span>
              <span className="block text-2xs text-muted-foreground">{m.note}</span>
            </span>
            {on && <Check className="size-3.5" aria-label="In use" />}
          </button>
        );
      })}
      <span className="flex-1" />
      <p className="mx-1 mt-1 border-t px-1 pt-2 pb-1 text-2xs text-muted-foreground">{c.name} keeps its own chat in this project. Your fx chat stays where it is.</p>
    </div>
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
