// The Linux machine's settings (Settings → Linux): what bootLinux() asks unkernel for.
// Kept in localStorage so the boot reads them before anything else loads; they apply on
// the next start of Linux (a restore resumes the machine a snapshot froze, with its CPUs
// and memory, so findRestore skips a snapshot taken under other settings).
import { useSyncExternalStore } from "react";

export type Swap = "off" | "zram" | "zswap";
export type LinuxConfig = {
  /** "auto": one less than the host's threads, at most 4. */
  cpus: "auto" | number;
  memoryMiB: number;
  /** Hot aarch64 code compiled to wasm while it runs; off runs the interpreter only. */
  jit: boolean;
  swap: Swap;
  /** Resume a saved machine (next dev already warm) instead of booting cold. */
  snapshots: boolean;
};

export const DEFAULT_LINUX: LinuxConfig = { cpus: "auto", memoryMiB: 3072, jit: true, swap: "off", snapshots: true };
export const MEMORY_CHOICES = [1024, 2048, 3072, 4096];
/** unkernel's MAX_CPUS is 16; more threads than the host has only queue up. */
export const maxCpus = () => Math.max(1, Math.min(16, navigator.hardwareConcurrency || 2));
export const autoCpus = () => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

const KEY = "v0id-linux";
const listeners = new Set<() => void>();
let current: LinuxConfig = read();

function read(): LinuxConfig {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LinuxConfig>;
    const c = { ...DEFAULT_LINUX, ...saved };
    if (c.cpus !== "auto" && !(Number.isInteger(c.cpus) && c.cpus >= 1)) c.cpus = "auto";
    if (!MEMORY_CHOICES.includes(c.memoryMiB)) c.memoryMiB = DEFAULT_LINUX.memoryMiB;
    if (!["off", "zram", "zswap"].includes(c.swap)) c.swap = "off";
    return c;
  } catch {
    return { ...DEFAULT_LINUX };
  }
}

export const linuxConfig = () => current;
export function setLinuxConfig(patch: Partial<LinuxConfig>) {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch {}
  for (const l of listeners) l();
}
export function useLinuxConfig() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => current);
}

/** The CPU count a config boots with. */
export const cpusOf = (c: LinuxConfig) => (c.cpus === "auto" ? autoCpus() : Math.min(c.cpus, maxCpus()));

// What the running machine was started with, so Settings can say a change waits for a restart.
let booted: LinuxConfig | null = null;
export const setBootedConfig = (c: LinuxConfig) => { booted = c; for (const l of listeners) l(); };
export function useBootedConfig() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => booted);
}
/** What the running machine really got: a restore keeps its snapshot's CPUs, and memory can fall back to less. */
export type Running = { cpus: number; memoryMiB: number };
let running: Running | null = null;
export const setRunning = (r: Running) => { running = r; for (const l of listeners) l(); };
export function useRunning() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => running);
}
/** True when `a` and `b` boot different machines (the snapshot switch doesn't count). */
export const machineDiffers = (a: LinuxConfig, b: LinuxConfig) =>
  cpusOf(a) !== cpusOf(b) || a.memoryMiB !== b.memoryMiB || a.jit !== b.jit || a.swap !== b.swap;
