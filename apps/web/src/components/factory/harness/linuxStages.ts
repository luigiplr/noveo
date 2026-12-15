// What Linux's start is doing now, read from the boot log (src/linux.ts bootNote), and a picture
// for each step for the start screen (LinuxTakeover.tsx) to form in points: a drive while the
// disk image downloads, a chip while the kernel compiles, a terminal while it boots. The pictures
// are 24-unit SVG paths, filled (panePoints.ts logoPoints: nonzero winding, so a hole runs the
// other way round); the scene morphs from one to the next.
import { useEffect, useState } from "react";
import { bootLog, onBootLog } from "@/linux";

export type LinuxStage = "download" | "compile" | "boot" | "up";
const ORDER: LinuxStage[] = ["download", "compile", "boot", "up"];

/** The step a boot log line says Linux has reached, or null for a line that says nothing new. */
function stageOf(line: string): LinuxStage | null {
  const l = line.replace(/^\[[^\]]*\]\s*/, "");
  if (/: (\d+%|done)(,| of)/.test(l)) return "download";
  if (l.startsWith("kernel worker started") || l.startsWith("compiling unkernel.wasm")) return "compile";
  if (/^(unkernel\.wasm compiled|guest memory|instantiating the kernel|booting:|restored the)/.test(l)) return "boot";
  if (l.startsWith("Linux up")) return "up";
  return null;
}

/** Linux's step now (never backwards), and whether the disk image is being downloaded (not read from this browser's cache). */
export function useLinuxStage(active: boolean): { stage: LinuxStage; downloading: boolean } {
  const [now, setNow] = useState<{ stage: LinuxStage; downloading: boolean }>({ stage: "download", downloading: false });
  useEffect(() => {
    if (!active) return;
    let stage: LinuxStage = "download", downloading = false;
    const feed = (line: string) => {
      const s = stageOf(line);
      // Only a fetch before the kernel starts (the bake's snapshot) is a download: the kernel's own
      // "% of" lines come later, as it streams into its compile (from the browser's cache once fetched).
      if (s === "download" && stage === "download" && /\d+% of/.test(line)) downloading = true;
      if (s && ORDER.indexOf(s) > ORDER.indexOf(stage)) stage = s;
    };
    for (const l of bootLog()) feed(l);
    // oxlint-disable-next-line react/set-state-in-effect -- catches up on the log so far as the subscription starts
    setNow({ stage, downloading });
    const off = onBootLog((l) => {
      feed(l);
      setNow((p) => (p.stage === stage && p.downloading === downloading ? p : { stage, downloading }));
    });
    return () => { off(); };
  }, [active]);
  return now;
}

/** How long each step's picture stays at least: its morph in (paneField.ts MORPH), then a moment whole. */
const DWELL_MS = 1700;

/**
 * The step to show: it follows `real` one step at a time, each held DWELL_MS at least, so a fast
 * boot (the image cached) still shows each picture in turn rather than skipping to the end.
 * "up" once the last picture has had its time.
 */
export function usePacedStage(real: LinuxStage, active: boolean): LinuxStage {
  const [shown, setShown] = useState<{ stage: LinuxStage; at: number }>(() => ({ stage: "download", at: performance.now() }));
  const behind = ORDER.indexOf(shown.stage) < ORDER.indexOf(real);
  useEffect(() => {
    if (!active || !behind) return;
    const t = setTimeout(() => setShown((s) => ({ stage: ORDER[ORDER.indexOf(s.stage) + 1]!, at: performance.now() })), Math.max(0, DWELL_MS - (performance.now() - shown.at)));
    return () => clearTimeout(t);
  }, [active, behind, shown]);
  return shown.stage;
}

// --- the pictures ------------------------------------------------------------------------
const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;
/** A frame `t` thick: the outside clockwise, the inside the other way, so it stays hollow. */
const ring = (x: number, y: number, w: number, h: number, t: number) => `${rect(x, y, w, h)}M${x + t} ${y + t}v${h - 2 * t}h${w - 2 * t}v${-(h - 2 * t)}Z`;

/** A drive, an arrow coming down into it. */
const DRIVE = [
  ring(2, 9, 20, 10, 1.3),
  rect(4.6, 15.2, 6, 1.4),
  rect(15.8, 15, 1.6, 1.6),
  rect(18.4, 15, 1.6, 1.6),
  rect(11.2, 1, 1.6, 4.4),
  "M8 5.2H16L12 8.8Z",
].join("");

/** A chip: a die with a core, three pins a side. */
const CHIP = [
  ring(6, 6, 12, 12, 1.3),
  rect(9.6, 9.6, 4.8, 4.8),
  ...[9, 12, 15].flatMap((p) => [rect(p - 0.6, 2.4, 1.2, 3.6), rect(p - 0.6, 18, 1.2, 3.6), rect(2.4, p - 0.6, 3.6, 1.2), rect(18, p - 0.6, 3.6, 1.2)]),
].join("");

/** A terminal window: its title bar, a prompt and a cursor. */
const TERMINAL = [
  ring(2, 4, 20, 16, 1.3),
  rect(2, 4, 20, 3.4),
  "M6 10.4L9.6 12.9L6 15.4V13.8L7.4 12.9L6 12Z",
  rect(11, 14.2, 5, 1.4),
].join("");

/** The picture and the line for each step. */
export function stagePicture(stage: LinuxStage, downloading: boolean): { logo: string; line: string } {
  switch (stage) {
    case "download": return { logo: DRIVE, line: downloading ? "Downloading Linux" : "Loading Linux" };
    case "compile": return { logo: CHIP, line: "Compiling the kernel" };
    default: return { logo: TERMINAL, line: "Booting Linux" };
  }
}
