// The data disk's health at boot, and the hand-off between two kernels on one disk.
// Pure functions (no VM, no DOM), so scripts/disk-health.test.mjs runs them in Node.
//
// Why the hand-off: a reload ends the page, and its Web Lock on the disk with it, but its
// kernel worker can run on for a moment (Chromium terminates a busy dedicated worker
// gracefully, and forcibly only after about 2 s). That worker keeps committing the guest's
// writes to the IndexedDB overlay. A new page that boots on the overlay meanwhile has two
// kernels writing one ext4: "Directory block failed checksum", "overlayfs: ... mounting
// read-only". unkernel's IdbStore has no writer fencing of its own, so the page that gets the
// disk waits until the page before it has been gone that long (handoffWaitMs).

/**
 * How long a page that just got the disk's lock waits before its kernel opens the disk:
 * the previous holder's last heartbeat (written every few seconds and as it is hidden or
 * closed) plus HANDOFF_GRACE_MS, minus what has passed since. 0 when there was none.
 */
export const HANDOFF_GRACE_MS = 3000;
export function handoffWaitMs(lastBeat: number | null, now: number, grace = HANDOFF_GRACE_MS): number {
  if (lastBeat === null || !Number.isFinite(lastBeat)) return 0;
  if (lastBeat > now) return grace; // the clock stepped back: wait the whole grace
  return Math.max(0, Math.min(grace, lastBeat + grace - now));
}

/**
 * Prints the data disk's device, its ext4 error count (kept in the superblock, so it also
 * catches damage an earlier session hit) and the kernel's lines about ext4, jbd2 and
 * overlayfs. Run as root: dmesg may be restricted.
 */
export const DAMAGE_PROBE = `d=$(awk '$2 == "/data" { print $1; exit }' /proc/mounts); d=\${d#/dev/}
echo "dev=$d"
echo "errors=$(cat /sys/fs/ext4/$d/errors_count 2>/dev/null || echo 0)"
dmesg | grep -E 'EXT4-fs|JBD2|jbd2|overlayfs' | tail -40`;

/**
 * Why the mounted data disk is damaged, from DAMAGE_PROBE's output, or null when it is fine.
 * A journal replay after a reload ("recovery complete") is normal; checksum failures, ext4
 * errors, an aborted journal or a root overlay that fell back to read-only are not.
 */
export function diskDamage(probe: string): string | null {
  const dev = /^dev=(\S*)/m.exec(probe)?.[1] || "wdb";
  const errors = Number(/^errors=(\d+)/m.exec(probe)?.[1] ?? 0);
  const esc = dev.replace(/[^\w-]/g, "");
  const bad = [
    new RegExp(`EXT4-fs error \\(device ${esc}\\)`),
    new RegExp(`EXT4-fs warning \\(device ${esc}\\):.*(checksum|corrupt)`, "i"),
    new RegExp(`EXT4-fs \\(${esc}\\):.*(checksum|corrupt|Remounting filesystem read-only|error count)`, "i"),
    /JBD2: .*(checksum|corrupt|error|failed|invalid|spotted)/i,
    new RegExp(`Aborting journal on device ${esc}`),
    /overlayfs: .*mounting read-only/,
  ];
  const lines = probe.split("\n").filter((l) => bad.some((re) => re.test(l)));
  if (!lines.length && !(errors > 0)) return null;
  const why = lines.slice(-4).map((l) => l.replace(/^\[\s*[\d.]+\]\s*/, "").trim());
  if (errors > 0) why.push(`${errors} ext4 error${errors === 1 ? "" : "s"} recorded on ${dev}`);
  return why.join("\n");
}

/**
 * Whether boot may rebuild a damaged disk by itself: at most once per disk store within
 * `windowMs`, so a disk that comes back damaged shows the repair card instead of looping.
 * `last` is what remember() stored before the previous rebuild (sessionStorage).
 */
export const AUTO_REPAIR_WINDOW_MS = 10 * 60_000;
export type RepairMark = { store: string; at: number };
export function mayAutoRepair(last: RepairMark | null, store: string, now: number, windowMs = AUTO_REPAIR_WINDOW_MS): boolean {
  return !last || last.store !== store || now - last.at >= windowMs || now < last.at;
}
