// Project settings › Linux: one project's own machine. Every setting follows Settings → Linux
// (src/linuxConfig.ts) until it's changed here, and "Use default" hands it back. Saved on the
// project (memoryMiB and linux, src/projectMemory.ts); the boot reads them for the project it opens.
import { useState } from "react";
import RotateCw from "lucide-react/icons/rotate-cw";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { cpusOf, machineDiffers, machineFor, MEMORY_CHOICES, useBootedConfig, useLinuxConfig, type LinuxConfig } from "@/linuxConfig";
import { setProjectLinux, setProjectMemory } from "@/projectMemory";
import { CpuControl, cpuHint, jitHint, LinuxRow, LinuxToggle, plural, snapshotsHint, SWAP_HINT, SWAP_OPTIONS, tooLittle } from "./linuxFields";
import { gb, MemorySlider } from "./MemorySlider";
import type { ProjectMeta } from "./ProjectTiles";

export function ProjectLinuxSettings({ project, current }: { project: ProjectMeta; current: boolean }) {
  const defaults = useLinuxConfig();
  const booted = useBootedConfig();
  const [restarting, setRestarting] = useState(false);
  const cfg = machineFor(defaults, project);
  // Its own only when the boot would use it (machineFor drops a size that isn't one of the choices).
  const own = (k: keyof LinuxConfig) => (k === "memoryMiB" ? !!project.memoryMiB && MEMORY_CHOICES.includes(project.memoryMiB) : project.linux?.[k] !== undefined);
  const changed = (k: keyof LinuxConfig) => current && !!booted && (k === "cpus" ? cpusOf(cfg) !== cpusOf(booted) : cfg[k] !== booted[k]);
  const pending = current && !!booted && (machineDiffers(cfg, booted) || cfg.snapshots !== booted.snapshots);
  const anyOwn = !!project.memoryMiB || Object.keys(project.linux ?? {}).length > 0;
  const set = (patch: Parameters<typeof setProjectLinux>[1]) => void setProjectLinux(project.id, patch);

  /** "Default" while it follows Settings → Linux, else a way back to it. */
  const aside = (k: keyof LinuxConfig, reset: () => void) =>
    own(k)
      ? <Button variant="quiet" size="inline" className="text-xs" onClick={reset}>Use default</Button>
      : <span className="text-2xs text-muted-foreground">Default</span>;

  async function restart() {
    setRestarting(true);
    try { await (await import("@/linux")).restartLinux(); } finally { setRestarting(false); }
  }
  function resetAll() {
    void setProjectMemory(project.id, undefined);
    set({ cpus: undefined, swap: undefined, snapshots: undefined, jit: undefined });
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Linux" description="The machine this project runs on. Each setting follows Settings → Linux until you change it here." />
      {pending && (
        <div className="flex items-center gap-3 rounded-lg border border-warn/40 bg-warn/10 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-ui font-medium">Restart to apply</p>
            <p className="text-xs text-muted-foreground">Your project is saved first, then the page reloads.</p>
          </div>
          <Button variant="outline" size="sm" disabled={restarting} onClick={() => void restart()}>{restarting ? <Spinner /> : <RotateCw />} Restart</Button>
        </div>
      )}

      <LinuxRow label="CPUs" htmlFor="project-linux-cpus" changed={changed("cpus")} hint={cpuHint(cfg)} aside={aside("cpus", () => set({ cpus: undefined }))}>
        <CpuControl id="project-linux-cpus" cfg={cfg} onChange={(cpus) => set({ cpus })} />
      </LinuxRow>

      <LinuxRow label="Memory" htmlFor="project-linux-memory" changed={changed("memoryMiB")} warn={tooLittle(cfg.memoryMiB)}
        hint={tooLittle(cfg.memoryMiB) ? `${gb(cfg.memoryMiB)} is tight. Installs and builds may run out.` : "Room for installs and builds. The browser may give less."}
        aside={aside("memoryMiB", () => void setProjectMemory(project.id, undefined))}>
        <div className="flex items-start gap-4">
          <MemorySlider id="project-linux-memory" label="Memory for this project" value={cfg.memoryMiB} risky={tooLittle} onChange={(mib) => void setProjectMemory(project.id, mib)} className="max-w-md flex-1 pt-1.5" />
          <span className="w-16 shrink-0 pt-0.5 text-right text-ui font-medium tabular-nums">{gb(cfg.memoryMiB)}</span>
          <span className="w-[46px] shrink-0" aria-hidden />
        </div>
      </LinuxRow>

      <LinuxRow label="Swap" changed={changed("swap")} hint={SWAP_HINT[cfg.swap]} aside={aside("swap", () => set({ swap: undefined }))}>
        <Segmented aria-label="Swap" value={cfg.swap} options={SWAP_OPTIONS} onValueChange={(swap) => set({ swap })} />
      </LinuxRow>

      <div className="space-y-4 border-t pt-4">
        <LinuxToggle id="project-linux-snapshots" label="Quick start" changed={changed("snapshots")} hint={snapshotsHint(cfg.snapshots)}
          aside={aside("snapshots", () => set({ snapshots: undefined }))} checked={cfg.snapshots} onChange={(snapshots) => set({ snapshots })} />
        <LinuxToggle id="project-linux-jit" label="JIT compiler" changed={changed("jit")} hint={jitHint(cfg.jit)} warn={!cfg.jit}
          aside={aside("jit", () => set({ jit: undefined }))} checked={cfg.jit} onChange={(jit) => set({ jit })} />
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{current ? "Changes apply the next time Linux starts." : "Open the project to start Linux with these."}</p>
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={!anyOwn} onClick={resetAll}>Use defaults</Button>
      </div>
    </div>
  );
}

/** Overview's Linux row: what this project sets itself, or "Default". */
export function linuxSummary(p: ProjectMeta): string {
  const l = p.linux ?? {};
  const parts = [
    p.memoryMiB && MEMORY_CHOICES.includes(p.memoryMiB) && gb(p.memoryMiB),
    l.cpus !== undefined && (l.cpus === "auto" ? "auto CPUs" : plural(l.cpus, "CPU")),
    l.swap && `swap ${SWAP_OPTIONS.find((o) => o.value === l.swap)?.label.toLowerCase()}`,
    l.snapshots !== undefined && `quick start ${l.snapshots ? "on" : "off"}`,
    l.jit !== undefined && `JIT ${l.jit ? "on" : "off"}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Default";
}
