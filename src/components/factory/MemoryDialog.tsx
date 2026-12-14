// Linux's memory per project (src/projectMemory.ts), in the app: reads the open project's own
// memory as it opens, says when a project switched to wants a restart, and, when memory runs
// short (src/memoryWatch.ts), offers the project more, which restarts Linux with it. The copy
// says "virtual machine": what Linux in the tab is, in words more people know.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogMedia, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { MEMORY_CHOICES, useBootedConfig, useLinuxConfig, useRunning } from "@/linuxConfig";
import { loadProjectMemory, setProjectMemory, useProjectMemory } from "@/projectMemory";
import { useFactory } from "@/ui/factory";
import { useTheme } from "@/ui/theme";
import { cn } from "@/ui/utils";
import { gb, MemorySlider } from "./MemorySlider";

const MOST = MEMORY_CHOICES[MEMORY_CHOICES.length - 1];

async function restart() {
  await (await import("@/linux")).restartLinux();
}

export function MemoryDialogs() {
  const projectId = useFactory((s) => s.projectId);
  const ready = useFactory((s) => s.phase === "ready");
  const own = useProjectMemory();
  const defaults = useLinuxConfig();
  const booted = useBootedConfig();
  const running = useRunning();
  const [offer, setOffer] = useState(false);
  const [restarting, setRestarting] = useState(false);
  // How much to give: a GB more than what ran out, to begin with.
  const now = running?.memoryMiB ?? booted?.memoryMiB ?? defaults.memoryMiB;
  const [pick, setPick] = useState<number | null>(null);
  const amount = pick ?? MEMORY_CHOICES.find((m) => m >= now + 1024) ?? MOST;
  // Asked once a page: "Not now" holds until Linux starts again.
  const asked = useRef(false);

  useEffect(() => {
    if (projectId) void loadProjectMemory(projectId).catch(() => {});
  }, [projectId]);

  // A project whose memory isn't what Linux started with: it applies after a restart.
  const wants = own?.id === projectId ? (own?.memoryMiB ?? defaults.memoryMiB) : null;
  const differs = ready && !!booted && wants !== null && wants !== booted.memoryMiB;
  useEffect(() => {
    if (!differs || wants === null) return;
    const id = toast(`This project uses ${gb(wants)} of memory`, {
      description: "Restart the virtual machine to apply it.",
      action: { label: "Restart", onClick: () => void restart() },
    });
    return () => { toast.dismiss(id); };
  }, [differs, wants]);

  // Short of memory, with room to give more: ask.
  const canOffer = ready && !!projectId && !!running && running.memoryMiB < MOST && (wants ?? defaults.memoryMiB) < MOST;
  useEffect(() => {
    if (!canOffer || asked.current) return;
    let stop = () => {};
    let gone = false;
    void Promise.all([import("@/memoryWatch"), import("@/linux")]).then(([{ watchMemory }, { guestMemory }]) => {
      if (gone) return;
      stop = watchMemory(guestMemory, () => { if (!asked.current) { asked.current = true; setOffer(true); } });
    });
    return () => { gone = true; stop(); };
  }, [canOffer]);

  // Dev only: ?lowmemory opens the offer once Linux is ready, to see it without running short.
  useEffect(() => {
    if (!import.meta.env.DEV || !ready || asked.current || !new URLSearchParams(location.search).has("lowmemory")) return;
    asked.current = true;
    setOffer(true);
  }, [ready]);

  async function accept() {
    if (!projectId) return;
    setRestarting(true);
    try {
      await setProjectMemory(projectId, amount);
      await restart();
    } catch (e) {
      setRestarting(false);
      toast.error("Couldn't restart the virtual machine.", { description: e instanceof Error ? e.message : undefined });
    }
  }

  const risky = (m: number) => m <= now;
  return (
    <Dialog open={offer} onOpenChange={(open) => { if (!open && !restarting) { setOffer(false); setPick(null); } }}>
      <DialogContent size="sm" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogMedia className="h-36 bg-warn/[0.03]"><MemoryPicture className="absolute inset-0" /></DialogMedia>
        <DialogHeader>
          <DialogTitle>Your project needs more memory</DialogTitle>
          <DialogDescription>
            The virtual machine it runs in is almost out. Give it more room for installs and builds. It restarts with the new size, and your work is saved first.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-ui font-medium">Memory</span>
              <span className={cn("text-heading font-medium tabular-nums", risky(amount) && "text-destructive")}>{gb(amount)}</span>
            </div>
            <MemorySlider label="Memory for this project" value={amount} onChange={setPick} risky={risky} />
            <p className={cn("text-xs", risky(amount) ? "text-destructive" : "text-muted-foreground")}>
              {risky(amount) ? `It ran out at ${gb(now)}. Pick more than that.` : `It has ${gb(now)} now.`}
            </p>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={restarting} onClick={() => { setOffer(false); setPick(null); }}>Not now</Button>
          <Button disabled={restarting || risky(amount)} onClick={() => void accept()}>
            {restarting && <Spinner />}
            {restarting ? "Restarting" : `Use ${gb(amount)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The stick of RAM in points (memoryScene.ts), loaded with the dialog. Nothing without WebGL. */
function MemoryPicture({ className }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { resolved } = useTheme();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false, scene: { dispose(): void } | null = null;
    void import("./memoryScene").then(({ createMemoryScene }) => {
      if (gone || !el.isConnected) return;
      const css = getComputedStyle(document.documentElement);
      const v = (k: string) => css.getPropertyValue(k).trim();
      try {
        scene = createMemoryScene(el, { still: matchMedia("(prefers-reduced-motion: reduce)").matches, dark: resolved === "dark", fg: v("--foreground"), warn: v("--warn") });
      } catch (e) { console.warn("[memory] no picture without WebGL", e); }
    });
    return () => { gone = true; scene?.dispose(); };
  }, [resolved]);
  return <div ref={box} aria-hidden className={cn("relative", className)} />;
}
