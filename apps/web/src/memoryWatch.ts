// Notices when Linux's memory runs short, so the app can offer the project more
// (src/components/factory/MemoryDialog.tsx). It reads the guest's /proc every so often while
// the tab is in view (src/linux.ts guestMemory: no sync, no save, a frozen dev server stays
// frozen). Short means the OOM killer stopped a process, or under a tenth of memory was free
// at two readings in a row (one alone can be a build's moment).

export type MemorySample = { totalKiB: number; availableKiB: number; oomKills: number };

const EVERY_MS = 20_000;
const LOW = 0.1;

/** Whether `now` is short of memory, given the reading before it (null: the first). */
export function isTight(now: MemorySample, before: MemorySample | null): boolean {
  if (before && now.oomKills > before.oomKills) return true;
  const low = (s: MemorySample) => s.totalKiB > 0 && s.availableKiB / s.totalKiB < LOW;
  return low(now) && !!before && low(before);
}

/** Calls `onTight` once, the first time memory runs short. Returns the stop. */
export function watchMemory(read: () => Promise<MemorySample | null>, onTight: () => void): () => void {
  let before: MemorySample | null = null, timer: ReturnType<typeof setTimeout> | undefined, stopped = false;
  const tick = async () => {
    if (document.visibilityState === "visible") {
      const now = await read().catch(() => null);
      if (stopped) return;
      if (now) {
        if (isTight(now, before)) { onTight(); return; }
        before = now;
      }
    }
    timer = setTimeout(() => void tick(), EVERY_MS);
  };
  timer = setTimeout(() => void tick(), EVERY_MS);
  return () => { stopped = true; clearTimeout(timer); };
}
