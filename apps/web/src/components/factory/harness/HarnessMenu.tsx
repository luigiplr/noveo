// The harness picker, on the left pane's first tab (App.tsx): fx by default, or Claude Code,
// Codex, OpenCode or pi in this project's Linux, swapped from outside the chat as well. Each row
// says whether that harness can run now; one that needs a download offers it in place,
// and a download shows its progress there (the chevron shimmers while it runs). With a CLI
// picked, the composer's model menu (chat/ModelPicker.tsx) lists that CLI's models (CliModels).
import { useEffect, useState } from "react";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/ui/utils";
import { useFactory } from "@/ui/factory";
import { stop as stopFx } from "@/ui/factory/turn";
import { CLIS, HARNESSES, connectName, harnessName, isCli, mb, type CliId, type HarnessId } from "@/harness/catalog";
import { chooseModel, downloadSize, harnessFor, harnessState, preferHarness, useHarnessState } from "@/harness/state";
import { cancelInstall, ensureHarness, installCli } from "@/harness/install";
import { modelsFor, routeFor, startModel } from "@/harness/launch";
import { detectGateways } from "@/harness/gateways";
import { showChat } from "@/ui/agentView";
import { HarnessMark } from "./HarnessMark";

/** The open project's harness, and switching it (with a toast to undo). Every harness control reads it here. */
export function useHarness() {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  useFactory((f) => f.settings); // a key added in Settings shows at once
  const current = harnessFor(s, projectId);
  const select = (id: HarnessId) => {
    if (id !== current) {
      const from = current;
      if (current === "fx" && isCli(id)) stopFx(); // an fx turn would keep running beside the CLI
      const before = harnessState().all;
      preferHarness(projectId, id);
      toast.success(`Switched to ${harnessName(id)}`, { description: "New projects start with it too.", action: { label: "Undo", onClick: () => preferHarness(projectId, from, before) } });
    }
    if (isCli(id)) showChat();
  };
  return { s, projectId, current, select, model: isCli(current) ? startModel(current) : null };
}

/** The model menu's label for a CLI's model: "Opus 5.5", or "Default" on its own default. */
export function cliModelLabel(id: CliId, model: string) {
  return modelsFor(id).find((x) => x.id === model)?.label ?? "Default";
}

const row = "flex min-h-11 items-center gap-2.5 rounded-md px-2 py-1.5";

/**
 * The harness button and its list. `place`: "tab", a chevron inside the pane's first tab (whose
 * label already names the harness); "row", the harness's mark and name, for the phone's row.
 */
export function HarnessPicker({ onOpenSettings, place = "tab" }: { onOpenSettings: () => void; place?: "tab" | "row" }) {
  const { s, current, select } = useHarness();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (open) void detectGateways(); }, [open]); // a gateway connected since shows here
  const close = () => setOpen(false);
  // A download in the background: the button shimmers, and says how far it is.
  const busy = s.download ? s.download.preparing
    ? `Preparing ${CLIS[s.download.id].name}`
    : `Downloading ${CLIS[s.download.id].name}, ${Math.min(100, Math.round((s.download.bytes / s.download.total) * 100))}%` : null;

  const cliRow = (id: CliId) => {
    const c = CLIS[id];
    const route = routeFor(id);
    const installed = id === "pi" || !!s.installed[id];
    const on = current === id;
    if (s.download?.id === id) {
      const preparing = !!s.download.preparing;
      const pct = Math.min(100, Math.round((s.download.bytes / s.download.total) * 100));
      return (
        <div key={id} className="my-0.5 flex flex-col gap-2 rounded-lg border px-2 py-2">
          <div className="flex items-center gap-2.5">
            <HarnessMark id={id} on />
            <span className="min-w-0 flex-1 truncate text-ui font-medium">{preparing ? "Preparing" : "Downloading"} {c.name}</span>
            <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={cancelInstall}>Cancel</Button>
          </div>
          <div role="progressbar" aria-label={`${c.name} download`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={preparing ? undefined : pct} aria-valuetext={preparing ? "Verifying and unpacking" : `${pct}%`} className="h-1 overflow-hidden rounded-full bg-muted">
            {preparing
              ? <div className="h-full w-full animate-pulse rounded-full bg-foreground motion-reduce:animate-none" />
              : <div className="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${pct}%` }} />}
          </div>
          <span className="text-2xs text-muted-foreground tabular-nums">{preparing ? "Verifying and unpacking…" : `${mb(s.download.bytes)} of ${mb(s.download.total)} · ${pct}%`}</span>
        </div>
      );
    }
    const failed = s.error?.id === id;
    // No "connect" here: a harness that can't reach a model yet says so in its pane once picked.
    const note = id === "pi" ? (route ? `Browser worker · ${route.label}` : "Browser worker") : !installed ? (failed ? "Didn’t download" : mb(downloadSize(id))) : route ? `Ready · ${route.label}` : "Ready";
    const body = (
      <>
        <HarnessMark id={id} on={on} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn("truncate text-ui", on && "font-medium")}>{c.name}</span>
          <span className="truncate text-2xs text-muted-foreground">{note}</span>
        </span>
      </>
    );
    if (installed) {
      return (
        <button key={id} type="button" onClick={() => { select(id); close(); }} className={cn(row, "group w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50", on ? "bg-accent" : "hover:bg-accent/60")}>
          {body}
          {on && <Check className="size-3.5 shrink-0" aria-label="In use" />}
        </button>
      );
    }
    return (
      <div key={id} className={row}>
        {body}
        <Button size="xs" variant="outline" disabled={!!s.download} onClick={() => void installCli(id)}>{failed ? "Try again" : "Download"}</Button>
      </div>
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {place === "tab" ? (
          <button type="button" aria-label={`Switch harness${busy ? `. ${busy}` : ""}`} title={busy ?? "Switch harness"} className={cn("grid h-6 w-5 shrink-0 place-items-center rounded-r-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:text-foreground", busy && "shimmer")}>
            <ChevronDown className="size-3" />
          </button>
        ) : (
          <Button size="sm" variant="outline" aria-label={`Harness: ${harnessName(current)}${busy ? `. ${busy}` : ""}`} title={busy ?? undefined} className={cn("h-8 gap-2 px-2.5", busy && "shimmer")}>
            <HarnessMark id={current} size="sm" on className="bg-transparent" />
            {harnessName(current)}
            <ChevronDown className="size-3 opacity-60" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-[min(20rem,calc(100vw-1.5rem))] p-1">
        <div className="flex items-center justify-between px-2 pt-1.5 pb-1 text-2xs text-muted-foreground">
          <span>Harness for this project</span>
          <button type="button" className="underline-offset-2 hover:text-foreground hover:underline" onClick={() => { setOpen(false); onOpenSettings(); }}>Settings</button>
        </div>
        <div role="group" aria-label="Harness" className="flex flex-col gap-0.5">
          {HARNESSES.map((id) => isCli(id) ? cliRow(id) : (
            <button key={id} type="button" onClick={() => { select(id); close(); }} className={cn(row, "group w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50", current === id ? "bg-accent" : "hover:bg-accent/60")}>
              <HarnessMark id={id} on={current === id} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className={cn("truncate text-ui", current === id && "font-medium")}>fx</span>
                <span className="truncate text-2xs text-muted-foreground">Built in</span>
              </span>
              {current === id && <Check className="size-3.5 shrink-0" aria-label="In use" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The model menu while a CLI runs the chat: its models, and what it runs on. */
export function CliModels({ id, onPick, onOpenSettings }: { id: CliId; onPick: () => void; onOpenSettings: () => void }) {
  const route = routeFor(id);
  const model = startModel(id);
  return (
    <div className="flex flex-col gap-0.5 p-1">
      {modelsFor(id).map((m) => {
        const on = model === m.id;
        return (
          <button
            key={m.id || "default"}
            type="button"
            disabled={!route}
            onClick={() => { chooseModel(id, m.id); onPick(); }}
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
      <div className="mt-1 flex items-center gap-2 border-t px-2 pt-2 pb-1 text-2xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{route ? `Runs on ${route.label}` : `Needs ${connectName(id)} or a gateway`}</span>
        {!route && <Button size="xs" variant="outline" onClick={onOpenSettings}>Connect</Button>}
      </div>
    </div>
  );
}
