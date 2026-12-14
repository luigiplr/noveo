// Settings → Agent → Harness: which program runs the agent. fx is built in and the default;
// Claude Code and Codex are their providers' own CLIs, downloaded once into this browser's
// Linux and run in the project's folder. The choice is for this project or for all of them.
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Segmented } from "@/components/ui/segmented";
import { StatusDot } from "@/components/ui/status-dot";
import { cn } from "@/ui/utils";
import { useFactory } from "@/ui/factory";
import { CLIS, HARNESSES, harnessName, isCli, mb, type HarnessId } from "@/harness/catalog";
import { chooseHarness, downloadSize, harnessFor, useHarnessState } from "@/harness/state";
import { ensureHarness, installCli, removeCli } from "@/harness/install";
import { connectName, routeFor } from "@/harness/launch";
import { HarnessMark } from "./HarnessMark";


export function HarnessSettings() {
  useEffect(ensureHarness, []);
  const s = useHarnessState();
  const projectId = useFactory((f) => f.projectId);
  const current = harnessFor(s, projectId);
  const [scope, setScope] = useState<"project" | "all">(projectId && s.byProject[projectId] ? "project" : "all");

  const status = (id: HarnessId) => {
    if (!isCli(id)) return { tone: "ok" as const, text: "Built in" };
    if (s.download?.id === id) return { tone: "agent" as const, text: `Downloading, ${Math.round((s.download.bytes / s.download.total) * 100)}%` };
    if (!routeFor(id)) return { tone: "warn" as const, text: `Needs ${connectName(id)} or a gateway` };
    return s.installed[id] ? { tone: "ok" as const, text: "Ready" } : { tone: "muted" as const, text: `${mb(downloadSize(id))} download` };
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field className="min-w-0 flex-1">
          <FieldLabel id="harness-label">Harness</FieldLabel>
          <FieldDescription>The program that runs the agent. fx is built in; the others run in this project’s Linux.</FieldDescription>
        </Field>
        <Segmented size="sm" fill={false} aria-label="Applies to" value={scope} onValueChange={setScope} options={[{ value: "project", label: "This project" }, { value: "all", label: "All projects" }]} />
      </div>
      <RadioGroup aria-labelledby="harness-label" value={current} onValueChange={(v) => chooseHarness(projectId, v as HarnessId, scope)} className="gap-2">
        {HARNESSES.map((id) => {
          const st = status(id);
          return (
            <label key={id} className={cn("group flex min-h-16 cursor-pointer items-center gap-3.5 rounded-lg border px-4 py-3 transition-colors", current === id ? "border-foreground/70 bg-card shadow-xs" : "hover:bg-accent/40")}>
              <RadioGroupItem value={id} aria-label={harnessName(id)} />
              <HarnessMark id={id} on={current === id} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-title font-medium">{harnessName(id)}{id === "fx" && <Badge variant="secondary">Default</Badge>}</span>
                <span className="block text-ui text-muted-foreground">{id === "fx" ? "Noveo’s agent. Shares its chat with the fx terminal and starts fastest." : `${CLIS[id].line} ${CLIS[id].provider ? `Runs on ${connectName(id)} models, from your key or a gateway.` : "Works with any provider you’ve connected, or a gateway."}`}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"><StatusDot tone={st.tone} />{st.text}</span>
            </label>
          );
        })}
      </RadioGroup>
      {isCli(current) && <Details id={current} installed={!!s.installed[current]} busy={!!s.download} />}
      <p className="text-xs text-muted-foreground">
        {isCli(current) ? `Keys go in when ${CLIS[current].name} starts and are never saved to the Linux disk.` : "fx and the Chat share one conversation per project. The other harnesses keep their own."}
      </p>
    </div>
  );
}

function Details({ id, installed, busy }: { id: Exclude<HarnessId, "fx">; installed: boolean; busy: boolean }) {
  const c = CLIS[id];
  const route = routeFor(id);
  return (
    <section aria-label={`${c.name} details`} className="grid grid-cols-[8rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-lg border bg-card px-4 py-3.5 text-ui max-sm:grid-cols-[minmax(0,1fr)_auto]">
      <span className="text-muted-foreground max-sm:hidden">Runs on</span>
      <span className="flex items-center gap-2"><StatusDot tone={route ? "ok" : "warn"} />{route ? route.label.replace(/^your/, "Your") : (CLIS[id].provider ? `No ${connectName(id)} key or gateway yet` : "No key or gateway yet")}</span>
      <span className="text-xs text-muted-foreground">Set in Models</span>
      <span className="text-muted-foreground max-sm:hidden">Version</span>
      <span className="font-mono text-xs">{c.id} {c.version}</span>
      <span />
      <span className="text-muted-foreground max-sm:hidden">Download</span>
      <span>{mb(downloadSize(id))}, once per browser{c.terms && <> · <a className="underline underline-offset-2" href={c.terms.url} target="_blank" rel="noreferrer">{c.terms.label}</a></>}</span>
      {installed
        ? <Button size="xs" variant="ghost" onClick={() => void removeCli(id)}>Remove</Button>
        : <Button size="xs" variant="outline" disabled={busy} onClick={() => void installCli(id)}>Download</Button>}
    </section>
  );
}
