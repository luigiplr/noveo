// Settings → Linux: the machine bootLinux() starts (src/linuxConfig.ts), and the open project's
// own memory (src/projectMemory.ts). Changes apply the next time Linux starts; the restart
// button saves the open project and reloads the page.
import { useState } from "react";
import { Check, Cpu, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  autoCpus, cpusOf, DEFAULT_LINUX, machineDiffers, maxCpus, setLinuxConfig, useBootedConfig, useLinuxConfig, useRunning,
  type LinuxConfig, type Swap,
} from "@/linuxConfig";
import { cn } from "@/ui/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { StatusDot } from "@/components/ui/status-dot";
import { gb, MemorySlider } from "./MemorySlider";
import { setProjectMemory, useProjectMemory } from "@/projectMemory";

const SWAPS: Array<[Swap, string]> = [["off", "Off"], ["zram", "Compressed"], ["zswap", "On disk"]];
const SWAP_HINT: Record<Swap, string> = {
  off: "When memory runs out, Linux stops the biggest process.",
  zram: "Compresses idle memory so more fits. A little slower.",
  zswap: "Moves idle memory to a file on the Linux disk.",
};
/** Under 2 GB, installs and builds can run out of memory. */
const tooLittle = (mib: number) => mib < 2048;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function LinuxSettings() {
  const cfg = useLinuxConfig();
  const own = useProjectMemory();
  // What the next start boots: the defaults, with the open project's memory.
  const next = own?.memoryMiB ? { ...cfg, memoryMiB: own.memoryMiB } : cfg;
  const booted = useBootedConfig();
  const running = useRunning();
  const [restarting, setRestarting] = useState(false);
  const changed = (k: keyof LinuxConfig) =>
    !!booted && (k === "cpus" ? cpusOf(next) !== cpusOf(booted) : next[k] !== booted[k]);
  const pending = !!booted && (machineDiffers(next, booted) || next.snapshots !== booted.snapshots);
  const isDefault = (Object.keys(DEFAULT_LINUX) as Array<keyof LinuxConfig>).every((k) => cfg[k] === DEFAULT_LINUX[k]);
  const threads = navigator.hardwareConcurrency || 0;
  const short = !!running && !!booted && running.memoryMiB < booted.memoryMiB;

  async function restart() {
    setRestarting(true);
    const { restartLinux } = await import("@/linux");
    await restartLinux();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Linux" description="The machine that runs your app in this tab." />

      {/* While a change waits, the card stays in view (the panel scrolls under it), so the restart is never hidden. */}
      <div className={cn("z-10 bg-background", pending && "sticky -top-5 -mx-1 px-1 pt-1 pb-1")}>
      <div className={cn("flex items-center gap-2.5 rounded-lg border p-3 transition-colors", pending && "border-warn/40 bg-warn/10")}>
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", pending ? "bg-warn/20 text-warn" : running ? "bg-ok/15 text-ok" : "bg-muted text-muted-foreground")}>
          {pending ? <RotateCw className="size-3.5" /> : running ? <Check className="size-3.5" /> : <Cpu className="size-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-ui font-medium">
            {pending ? "Restart to apply" : running ? `Running · ${plural(running.cpus, "CPU")} · ${gb(running.memoryMiB)}` : "Linux is starting"}
          </p>
          <p className="text-xs text-muted-foreground">
            {pending ? "Your project is saved first, then the page reloads."
              : short ? `The browser couldn't spare ${gb(booted.memoryMiB)}.`
              : running ? "Changes here apply the next time Linux starts."
              : "You can change these now. They apply when you restart."}
          </p>
        </div>
        {(pending || running) && (
          <Button variant={pending ? "default" : "outline"} size="sm" className="shrink-0" disabled={restarting || !booted} onClick={() => void restart()}>
            {restarting ? <Spinner /> : <RotateCw className="size-3.5" />}
            {restarting ? "Restarting" : "Restart"}
          </Button>
        )}
      </div>
      </div>

      <Row label="CPUs" htmlFor="linux-cpus" changed={changed("cpus")}
        hint={cfg.cpus === "auto"
          ? `Auto uses ${autoCpus()} of this device's ${threads} threads.`
          : `This device has ${threads} threads. More than ${autoCpus()} can slow the page down.`}>
        <div className="flex items-center gap-4">
          <Slider
            id="linux-cpus" aria-label="CPUs" min={1} max={maxCpus()} step={1} value={[cpusOf(cfg)]}
            onValueChange={([n]) => setLinuxConfig({ cpus: n })} className="max-w-md flex-1"
          />
          <span className="w-14 shrink-0 text-right text-ui font-medium tabular-nums">{plural(cpusOf(cfg), "CPU")}</span>
          <Button
            variant={cfg.cpus === "auto" ? "secondary" : "ghost"} size="sm" className="h-7 shrink-0 px-2.5 text-xs"
            aria-pressed={cfg.cpus === "auto"} onClick={() => setLinuxConfig({ cpus: "auto" })}
          >Auto</Button>
        </div>
      </Row>

      <Row label="Memory" htmlFor="linux-memory" changed={!own?.memoryMiB && changed("memoryMiB")}
        hint={tooLittle(cfg.memoryMiB) ? `${gb(cfg.memoryMiB)} is tight. Installs and builds may run out.` : "Every project's default. More room for installs and builds. The browser may give less."}
        warn={tooLittle(cfg.memoryMiB)}>
        <div className="flex items-start gap-4">
          <MemorySlider id="linux-memory" label="Memory" value={cfg.memoryMiB} onChange={(memoryMiB) => setLinuxConfig({ memoryMiB })} risky={tooLittle} className="max-w-md flex-1 pt-1.5" />
          <span className="w-16 shrink-0 pt-0.5 text-right text-ui font-medium tabular-nums">{gb(cfg.memoryMiB)}</span>
          <span className="w-[46px] shrink-0" aria-hidden />
        </div>
      </Row>

      {own && (
        <Row label="This project" htmlFor="linux-project-memory" changed={!!own.memoryMiB && changed("memoryMiB")}
          hint={own.memoryMiB ? (tooLittle(own.memoryMiB) ? `${gb(own.memoryMiB)} is tight. Installs and builds may run out.` : `This project always gets ${gb(own.memoryMiB)}.`) : `Uses the default, ${gb(cfg.memoryMiB)}.`}
          warn={!!own.memoryMiB && tooLittle(own.memoryMiB)}>
          <div className="flex items-start gap-4">
            <MemorySlider
              id="linux-project-memory" label="Memory for this project" value={next.memoryMiB} risky={tooLittle} className="max-w-md flex-1 pt-1.5"
              onChange={(m) => void setProjectMemory(own.id, m)}
            />
            <span className="w-16 shrink-0 pt-0.5 text-right text-ui font-medium tabular-nums">{gb(next.memoryMiB)}</span>
            <Button
              variant={own.memoryMiB ? "ghost" : "secondary"} size="sm" className="h-7 shrink-0 px-2.5 text-xs"
              aria-pressed={!own.memoryMiB} onClick={() => void setProjectMemory(own.id, undefined)}
            >Default</Button>
          </div>
        </Row>
      )}

      <Row label="Swap" changed={changed("swap")} hint={SWAP_HINT[cfg.swap]}>
        <Segmented aria-label="Swap" value={cfg.swap} options={SWAPS.map(([value, label]) => ({ value, label }))} onValueChange={(swap) => setLinuxConfig({ swap })} />
      </Row>

      <div className="space-y-4 border-t pt-4">
        <Toggle
          id="linux-snapshots"
          label="Quick start"
          changed={changed("snapshots")}
          hint={cfg.snapshots ? "Picks up where Linux left off, with the dev server already running." : "Linux boots from scratch every time. Slower to start."}
          checked={cfg.snapshots}
          onChange={(snapshots) => setLinuxConfig({ snapshots })}
        />
        <Toggle
          id="linux-jit"
          label="JIT compiler"
          changed={changed("jit")}
          hint={cfg.jit ? "Compiles hot code as it runs. Turn it off only to chase a crash." : "Off. Everything runs several times slower."}
          warn={!cfg.jit}
          checked={cfg.jit}
          onChange={(jit) => setLinuxConfig({ jit })}
        />
      </div>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={isDefault} onClick={() => setLinuxConfig({ ...DEFAULT_LINUX })}>Use defaults</Button>
      </div>
    </div>
  );
}

/** A dot beside a label whose value differs from the running machine's. */
function ChangedDot({ on }: { on: boolean }) {
  if (!on) return null;
  return <StatusDot tone="warn" label="Changed" title="Changed. Restart to apply." />;
}

function Row({ label, htmlFor, hint, changed, warn, children }: { label: string; htmlFor?: string; hint: string; changed: boolean; warn?: boolean; children: React.ReactNode }) {
  return (
    <Field>
      <FieldLabel htmlFor={htmlFor}>{label}<ChangedDot on={changed} /></FieldLabel>
      {children}
      <FieldDescription className={cn(warn && "text-destructive")}>{hint}</FieldDescription>
    </Field>
  );
}

function Toggle({ id, label, hint, checked, changed, warn, onChange }: { id: string; label: string; hint: string; checked: boolean; changed: boolean; warn?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={id} className="flex items-center gap-1.5 text-ui">{label}<ChangedDot on={changed} /></Label>
        <p className={cn("text-xs", warn ? "text-warn-text" : "text-muted-foreground")}>{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
