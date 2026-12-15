// The rows Settings → Linux (the defaults) and Project settings › Linux (one project's own
// choices) both draw: the CPU control, swap choices, hints, and the changed-since-boot dot.
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { autoCpus, cpusOf, maxCpus, type LinuxConfig, type Swap } from "@/linuxConfig";
import { cn } from "@/ui/utils";

export const SWAP_OPTIONS: Array<{ value: Swap; label: string }> = [{ value: "off", label: "Off" }, { value: "zram", label: "Compressed" }, { value: "zswap", label: "On disk" }];
export const SWAP_HINT: Record<Swap, string> = {
  off: "When memory runs out, Linux stops the biggest process.",
  zram: "Compresses idle memory so more fits. A little slower.",
  zswap: "Moves idle memory to a file on the Linux disk.",
};
/** Under 2 GB, installs and builds can run out of memory. */
export const tooLittle = (mib: number) => mib < 2048;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function cpuHint(cfg: LinuxConfig) {
  const threads = navigator.hardwareConcurrency || 0;
  return cfg.cpus === "auto"
    ? `Auto uses ${autoCpus()} of this device's ${threads} threads.`
    : `This device has ${threads} threads. More than ${autoCpus()} can slow the page down.`;
}
export const snapshotsHint = (on: boolean) => (on ? "Picks up where Linux left off, with the dev server already running." : "Linux boots from scratch every time. Slower to start.");
export const jitHint = (on: boolean) => (on ? "Compiles hot code as it runs. Turn it off only to chase a crash." : "Off. Everything runs several times slower.");

/** CPUs: a slider, the count, and Auto. */
export function CpuControl({ id, cfg, onChange }: { id: string; cfg: LinuxConfig; onChange: (cpus: LinuxConfig["cpus"]) => void }) {
  return (
    <div className="flex items-center gap-4">
      <Slider id={id} aria-label="CPUs" min={1} max={maxCpus()} step={1} value={[cpusOf(cfg)]} onValueChange={([n]) => n && onChange(n)} className="max-w-md flex-1" />
      <span className="w-14 shrink-0 text-right text-ui font-medium tabular-nums">{plural(cpusOf(cfg), "CPU")}</span>
      <Button variant={cfg.cpus === "auto" ? "secondary" : "ghost"} size="sm" className="h-7 shrink-0 px-2.5 text-xs" aria-pressed={cfg.cpus === "auto"} onClick={() => onChange("auto")}>Auto</Button>
    </div>
  );
}

/** A dot beside a label whose value differs from the running machine's. */
function ChangedDot({ on }: { on: boolean }) {
  if (!on) return null;
  return <StatusDot tone="warn" label="Changed" title="Changed. Restart to apply." />;
}

/** A labelled setting. `aside` sits at the label's right (a project's "Default" or "Use default"). */
export function LinuxRow({ label, htmlFor, hint, changed, warn, aside, children }: { label: string; htmlFor?: string; hint: string; changed: boolean; warn?: boolean; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Field>
      <div className="flex items-center justify-between gap-3">
        <FieldLabel htmlFor={htmlFor}>{label}<ChangedDot on={changed} /></FieldLabel>
        {aside}
      </div>
      {children}
      <FieldDescription className={cn(warn && "text-destructive")}>{hint}</FieldDescription>
    </Field>
  );
}

export function LinuxToggle({ id, label, hint, checked, changed, warn, aside, onChange }: { id: string; label: string; hint: string; checked: boolean; changed: boolean; warn?: boolean; aside?: React.ReactNode; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={id} className="flex items-center gap-1.5 text-ui">{label}<ChangedDot on={changed} /></Label>
        <p className={cn("text-xs", warn ? "text-warn-text" : "text-muted-foreground")}>{hint}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {aside}
        <Switch id={id} checked={checked} onCheckedChange={onChange} />
      </div>
    </div>
  );
}
