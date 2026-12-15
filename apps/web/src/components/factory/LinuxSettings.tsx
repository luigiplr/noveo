// Settings → Linux: the machine defaults bootLinux() starts with (src/linuxConfig.ts). An open
// project's own settings still determine its effective machine here; they are edited in
// All projects → Project settings (ProjectSettings.tsx). Restart saves the project first.
import { useState } from "react";
import Check from "lucide-react/icons/check";
import Cpu from "lucide-react/icons/cpu";
import RotateCw from "lucide-react/icons/rotate-cw";
import { Button } from "@/components/ui/button";
import { cpusOf, DEFAULT_LINUX, machineDiffers, machineFor, setLinuxConfig, useBootedConfig, useLinuxConfig, useRunning, type LinuxConfig } from "@/linuxConfig";
import { cn } from "@/ui/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/segmented";
import { useProjectMemory } from "@/projectMemory";
import { gb, MemorySlider } from "./MemorySlider";
import { CpuControl, cpuHint, jitHint, LinuxRow as Row, LinuxToggle as Toggle, plural, snapshotsHint, SWAP_HINT, SWAP_OPTIONS, tooLittle } from "./linuxFields";

export function LinuxSettings() {
  const cfg = useLinuxConfig();
  const own = useProjectMemory();
  // What the next start boots: the defaults, with the open project's own settings.
  const next = machineFor(cfg, own);
  /** The open project sets this one itself, so a change to the default doesn't reach this machine. */
  const ownKey = (k: keyof LinuxConfig) => (k === "memoryMiB" ? !!own?.memoryMiB : own?.linux[k] !== undefined);
  const booted = useBootedConfig();
  const running = useRunning();
  const [restarting, setRestarting] = useState(false);
  const changed = (k: keyof LinuxConfig) =>
    !!booted && !ownKey(k) && (k === "cpus" ? cpusOf(next) !== cpusOf(booted) : next[k] !== booted[k]);
  const pending = !!booted && (machineDiffers(next, booted) || next.snapshots !== booted.snapshots);
  const isDefault = (Object.keys(DEFAULT_LINUX) as Array<keyof LinuxConfig>).every((k) => cfg[k] === DEFAULT_LINUX[k]);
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

      <Row label="CPUs" htmlFor="linux-cpus" changed={changed("cpus")} hint={cpuHint(cfg)} aside={<OwnNote on={ownKey("cpus")} />}>
        <CpuControl id="linux-cpus" cfg={cfg} onChange={(cpus) => setLinuxConfig({ cpus })} />
      </Row>

      <Row label="Memory" htmlFor="linux-memory" changed={changed("memoryMiB")} aside={<OwnNote on={ownKey("memoryMiB")} />}
        hint={tooLittle(cfg.memoryMiB) ? `${gb(cfg.memoryMiB)} is tight. Installs and builds may run out.` : "Every project's default. More room for installs and builds. The browser may give less."}
        warn={tooLittle(cfg.memoryMiB)}>
        <div className="flex items-start gap-4">
          <MemorySlider id="linux-memory" label="Memory" value={cfg.memoryMiB} onChange={(memoryMiB) => setLinuxConfig({ memoryMiB })} risky={tooLittle} className="max-w-md flex-1 pt-1.5" />
          <span className="w-16 shrink-0 pt-0.5 text-right text-ui font-medium tabular-nums">{gb(cfg.memoryMiB)}</span>
          <span className="w-[46px] shrink-0" aria-hidden />
        </div>
      </Row>

      <Row label="Swap" changed={changed("swap")} hint={SWAP_HINT[cfg.swap]} aside={<OwnNote on={ownKey("swap")} />}>
        <Segmented aria-label="Swap" value={cfg.swap} options={SWAP_OPTIONS} onValueChange={(swap) => setLinuxConfig({ swap })} />
      </Row>

      <div className="space-y-4 border-t pt-4">
        <Toggle
          id="linux-snapshots"
          label="Quick start"
          changed={changed("snapshots")}
          hint={snapshotsHint(cfg.snapshots)}
          aside={<OwnNote on={ownKey("snapshots")} />}
          checked={cfg.snapshots}
          onChange={(snapshots) => setLinuxConfig({ snapshots })}
        />
        <Toggle
          id="linux-jit"
          label="JIT compiler"
          changed={changed("jit")}
          hint={jitHint(cfg.jit)}
          aside={<OwnNote on={ownKey("jit")} />}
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

/** Beside a default the open project replaces with its own. */
function OwnNote({ on }: { on: boolean }) {
  if (!on) return null;
  return <span className="text-2xs text-muted-foreground">This project sets its own</span>;
}
