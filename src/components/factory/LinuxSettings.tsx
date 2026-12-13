// Settings → Linux: the machine bootLinux() starts (src/linuxConfig.ts). Changes apply the
// next time Linux starts; the restart button saves the open project and reloads the page.
import { useState } from "react";
import { Check, Cpu, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  autoCpus, cpusOf, DEFAULT_LINUX, machineDiffers, maxCpus, MEMORY_CHOICES, setLinuxConfig, useBootedConfig, useLinuxConfig, useRunning,
  type LinuxConfig, type Swap,
} from "@/linuxConfig";
import { cn } from "@/ui/utils";

const SWAPS: Array<[Swap, string]> = [["off", "Off"], ["zram", "Compressed"], ["zswap", "On disk"]];
const SWAP_HINT: Record<Swap, string> = {
  off: "When memory runs out, Linux stops the biggest process.",
  zram: "Compresses idle memory so more fits. A little slower.",
  zswap: "Moves idle memory to a file on the Linux disk.",
};
const gb = (mib: number) => `${+(mib / 1024).toFixed(1)} GB`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function LinuxSettings() {
  const cfg = useLinuxConfig();
  const booted = useBootedConfig();
  const running = useRunning();
  const [restarting, setRestarting] = useState(false);
  const changed = (k: keyof LinuxConfig) =>
    !!booted && (k === "cpus" ? cpusOf(cfg) !== cpusOf(booted) : cfg[k] !== booted[k]);
  const pending = !!booted && (machineDiffers(cfg, booted) || cfg.snapshots !== booted.snapshots);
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
      <div className="space-y-1">
        <h2 className="text-[15px] font-medium tracking-tight">Linux</h2>
        <p className="text-xs leading-relaxed text-muted-foreground">The machine that runs your app in this tab.</p>
      </div>

      {/* While a change waits, the card stays in view (the panel scrolls under it), so the restart is never hidden. */}
      <div className={cn("z-10 bg-background", pending && "sticky -top-5 -mx-1 px-1 pt-1 pb-1")}>
      <div className={cn("flex items-center gap-2.5 rounded-lg border p-3 transition-colors", pending && "border-warn/40 bg-warn/10")}>
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", pending ? "bg-warn/20 text-warn" : running ? "bg-ok/15 text-ok" : "bg-muted text-muted-foreground")}>
          {pending ? <RotateCw className="size-3.5" /> : running ? <Check className="size-3.5" /> : <Cpu className="size-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium">
            {pending ? "Restart to apply" : running ? `Running · ${plural(running.cpus, "CPU")} · ${gb(running.memoryMiB)}` : "Linux is starting"}
          </p>
          <p className="text-xs text-muted-foreground">
            {pending ? "Your project is saved first, then the page reloads."
              : short ? `The browser couldn't spare ${gb(booted!.memoryMiB)}.`
              : running ? "Changes here apply the next time Linux starts."
              : "You can change these now. They apply when you restart."}
          </p>
        </div>
        {(pending || running) && (
          <Button variant={pending ? "default" : "outline"} size="sm" className="shrink-0" disabled={restarting || !booted} onClick={() => void restart()}>
            {restarting ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCw className="size-3.5" />}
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
          <span className="w-14 shrink-0 text-right text-[13px] font-medium tabular-nums">{plural(cpusOf(cfg), "CPU")}</span>
          <Button
            variant={cfg.cpus === "auto" ? "secondary" : "ghost"} size="sm" className="h-7 shrink-0 px-2.5 text-xs"
            aria-pressed={cfg.cpus === "auto"} onClick={() => setLinuxConfig({ cpus: "auto" })}
          >Auto</Button>
        </div>
      </Row>

      <Row label="Memory" changed={changed("memoryMiB")} hint="More room for big installs and builds. The browser may give less.">
        <div className="flex items-start gap-4">
          <div className="max-w-md flex-1 space-y-1.5 pt-1.5">
            <Slider
              aria-label="Memory" min={0} max={MEMORY_CHOICES.length - 1} step={1}
              value={[Math.max(0, MEMORY_CHOICES.indexOf(cfg.memoryMiB as (typeof MEMORY_CHOICES)[number]))]}
              onValueChange={([i]) => setLinuxConfig({ memoryMiB: MEMORY_CHOICES[i] })}
            />
            <div className="flex justify-between text-[10.5px] text-muted-foreground tabular-nums" aria-hidden>
              {MEMORY_CHOICES.map((m) => <span key={m}>{gb(m)}</span>)}
            </div>
          </div>
          <span className="w-14 shrink-0 pt-0.5 text-right text-[13px] font-medium tabular-nums">{gb(cfg.memoryMiB)}</span>
          <span className="w-[46px] shrink-0" aria-hidden />
        </div>
      </Row>

      <Row label="Swap" changed={changed("swap")} hint={SWAP_HINT[cfg.swap]}>
        <Segmented label="Swap" value={cfg.swap} options={SWAPS} onChange={(v) => setLinuxConfig({ swap: v as Swap })} />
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
  return <span className="size-1.5 rounded-full bg-warn" title="Changed. Restart to apply." aria-label="Changed" />;
}

function Row({ label, htmlFor, hint, changed, children }: { label: string; htmlFor?: string; hint: string; changed: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="flex items-center gap-1.5 text-[13px]">{label}<ChangedDot on={changed} /></Label>
      {children}
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-lg bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-8 rounded-md text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            value === v ? "bg-background text-foreground shadow-xs dark:bg-input/40" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Toggle({ id, label, hint, checked, changed, warn, onChange }: { id: string; label: string; hint: string; checked: boolean; changed: boolean; warn?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={id} className="flex items-center gap-1.5 text-[13px]">{label}<ChangedDot on={changed} /></Label>
        <p className={cn("text-xs", warn ? "text-[oklch(0.52_0.13_65)] dark:text-warn" : "text-muted-foreground")}>{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
