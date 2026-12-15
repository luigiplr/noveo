// The preview pane's states around the app: Linux or the dev server starting, Linux that couldn't
// start (with the disk's repair, save and reset), a build error, the agent at work, an empty
// page, a stopped preview, and nothing built yet.
import { useState } from "react";
import Check from "lucide-react/icons/check";
import ChevronRight from "lucide-react/icons/chevron-right";
import CircleAlert from "lucide-react/icons/circle-exclamation-point";
import RotateCw from "lucide-react/icons/rotate-cw";
import { BootLogView } from "./BootLog";
import { Button } from "@/components/ui/button";
import { reload, repairDisk, resetLinux, restartPreview, saveProjects, takeDiskHere, useFactory, type BootStep } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useSeconds } from "./useElapsed";
import { useDevActivity } from "./useDevActivity";
import { IdleFrame, type IdleDevice } from "./IdleFrame";
import { BOOT_NOTE, BootStage, SCENE_LINE } from "./BootStage";
import { CodeGutter } from "./CodeGutter";
import { WorkTerminal } from "./WorkTerminal";
import { FixItButton } from "./FixItButton";
import { Spinner } from "@/components/ui/spinner";
import { uiSetOf } from "./paneShapes";
import { MovePicture } from "./MoveProjectDialog";
import { siLinux } from "simple-icons";

function Center({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid size-full place-items-center overflow-auto p-8", className)}>{children}</div>;
}

/**
 * Linux starting: the mark forming out of the points, and the word under it in points too, over a
 * transparent DOM copy of it (its box is the glyphs'; screen readers read it). No timer: the
 * moving points say it is working; a step shows, as one line, only once it has failed or is stuck.
 */
/** The line under the scene's word: what it is doing now. Each new line fades up into place. */
const NOTE = BOOT_NOTE;

/**
 * Linux or the dev server starting (word "Starting"/"Restarting"), or the page loading ("Loading"):
 * the mark and the word, and under them what it is waiting on and for how long.
 */
export function Booting({ word = "Starting", note, stack }: { word?: string; note?: string | null; stack?: string }) {
  const all = useFactory((s) => s.steps);
  const steps = all.filter((s) => s.id !== "turbo");
  const [t0] = useState(() => Date.now());
  const secs = useSeconds(t0);
  const [log, setLog] = useState(false);
  const waiting = useFactory((s) => s.bootWaiting);
  const failed = steps.find((s) => s.state === "error");
  // The dev server's own start (a stack's first install can take minutes) says so past a minute, with the log.
  const turbo = all.find((s) => s.id === "turbo");
  const slowServer = secs > 60 && turbo?.state === "active" ? { ...turbo, label: stack ?? turbo.label } : undefined;
  const stuck = failed ?? (secs > 20 ? steps.find((s) => s.state === "active") ?? steps.find((s) => s.state === "pending") : undefined) ?? slowServer;
  // A dev server that answers, on the page's first request: what its log says it is doing.
  const activity = useDevActivity(word === "Loading");
  return (
    <BootStage word={word}>
      {waiting && (
        <p data-scene-word role="status" className={SCENE_LINE}>
          {waiting === "disk-lock" ? "Linux is open in another tab" : "Waiting for the preview"}
        </p>
      )}
      {!waiting && note && <p key={note} data-scene-word role="status" className={SCENE_LINE}>{note}</p>}
      {!waiting && !note && stuck && (
        <>
          <p data-scene-word role="status" className={SCENE_LINE}>{stuck.label} {stuck.state === "error" ? "failed" : "waiting"}</p>
          <p data-void-text="tight" className={cn(NOTE, "mt-1 flex items-center gap-1.5")}>
            <StepIcon step={stuck} />
            <Button variant="quiet" size="inline" onClick={() => setLog((o) => !o)}>{log ? "Hide log" : "Boot log"}</Button>
          </p>
        </>
      )}
      {/* Simple lines are the scene's own words, in points (PaneScene reads them here): the DOM copy only sets their place and size. */}
      {/* "Loading" is a dev server that answers working on the page's first request, not a boot. */}
      {!waiting && !note && !stuck && stack && <p key={activity} data-scene-word className={SCENE_LINE}>{word === "Loading" ? activity ?? "Loading the page" : `Booting ${stack}`}</p>}
      {log && <div data-void-text className="mt-3 w-[min(28rem,calc(100vw-4rem))]"><BootLogView compact className="h-56 overflow-hidden rounded-md border text-left" /></div>}
    </BootStage>
  );
}

function StepIcon({ step }: { step: BootStep }) {
  return (
    <span className="grid size-3.5 shrink-0 place-items-center">
      {step.state === "done" && <Check className="size-3.5 text-ok" />}
      {step.state === "active" && <Spinner />}
      {step.state === "pending" && <span className="size-1.5 rounded-full bg-border" />}
      {step.state === "error" && <CircleAlert className="size-3.5 text-destructive" />}
    </span>
  );
}

/** One plain line for why Linux didn't come up, from the error. */
function bootCause(error: string): { why: string; dev: boolean } {
  if (/next dev|kept exiting|keeps exiting|dev server/i.test(error)) return { why: "The dev server keeps stopping.", dev: true };
  if (/mount|ext4|erofs|superblock|i\/o error|disk/i.test(error)) return { why: "The saved disk is damaged.", dev: false };
  return { why: "Something went wrong while it started.", dev: false };
}

/** Linux (or next dev in it) didn't come up: calm and centred, as the preview's other errors. */
export function BootFailed({ forced }: { forced?: "disk-broken" | "disk-in-use" | "disk-moved" | "sw-timeout" }) {
  const error = useFactory((s) => s.error) ?? (forced ? "DiskBrokenError: EXT4-fs (wdb): bad geometry: block count exceeds size of device" : "");
  const problem = useFactory((s) => s.bootProblem) ?? forced ?? null;
  const [open, setOpen] = useState<"log" | "details" | null>(null);
  const [busy, setBusy] = useState<"repair" | "save" | "reset" | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { why, dev } = problem === "disk-broken"
    ? { why: "The saved disk is damaged. Your projects can still be copied off it.", dev: false }
    : problem === "disk-in-use"
      ? { why: error && !forced ? error : "Linux is already running in other tabs, the most this browser can run. Close one, or move Linux here.", dev: false }
      : problem === "disk-moved"
        ? { why: "Linux moved to another tab of this browser.", dev: false }
        : problem === "sw-timeout"
          ? { why: "The preview's worker didn't start.", dev: false }
          : bootCause(error);
  const useHere = () => {
    setBusy("repair"); setNote(null);
    void takeDiskHere().catch((e: unknown) => { setBusy(null); setNote(e instanceof Error ? e.message : "The other tab didn't let go. Close it, then try again."); });
  };
  const repair = () => { setBusy("repair"); void repairDisk().catch(() => { setBusy(null); setNote("The disk couldn't be repaired. Save your projects, then reset Linux."); }); };
  const save = () => {
    setBusy("save"); setNote(null);
    saveProjects().then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: "noveo-projects.tar.gz" });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote("Saved noveo-projects.tar.gz.");
    }, () => setNote("Nothing on the disk could be read.")).finally(() => setBusy(null));
  };
  const reset = () => { setBusy("reset"); void resetLinux().catch(() => setBusy(null)); };
  const spin = (k: typeof busy) => (busy === k ? <Spinner /> : null);
  return (
    <Center>
      <div data-void-text className="w-full max-w-md text-center">
        {problem === "disk-in-use"
          // Linux, in points, going from the other tab to this one while it moves (moveScene.ts).
          ? <div className="relative mx-auto mb-4 h-44 w-full"><MovePicture path={siLinux.path} moving={busy === "repair"} step={busy === "repair" ? "opening" : undefined} from="Other tab" to="This tab" /></div>
          : <div data-scene-mark className="mx-auto mb-6 size-24" />}
        <p className="text-title font-medium tracking-tight">Linux couldn't start</p>
        <p className="mt-1 text-ui text-balance text-muted-foreground">{why}</p>
        {problem === "disk-in-use" ? (
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" onClick={useHere} disabled={busy !== null}>{spin("repair")} {busy === "repair" ? "Moving it here…" : "Move it here"}</Button>
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => window.close()} disabled={busy !== null}>Close</Button>
          </div>
        ) : problem === "disk-broken" ? (
          confirmReset ? (
            <div className="mt-4 rounded-lg border px-4 py-3">
              <p className="text-ui">Reset Linux? Projects you haven't saved are lost. Chats and versions stay.</p>
              <div className="mt-3 flex justify-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)} disabled={busy !== null}>Cancel</Button>
                <Button size="sm" variant="destructive" onClick={reset} disabled={busy !== null}>{spin("reset")} Reset Linux</Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={repair} disabled={busy !== null}>{spin("repair") ?? <RotateCw className="size-3.5" />} {busy === "repair" ? "Repairing…" : "Repair disk"}</Button>
              <Button size="sm" variant="outline" onClick={save} disabled={busy !== null}>{spin("save")} Save my projects</Button>
              <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setConfirmReset(true)} disabled={busy !== null}>Reset Linux</Button>
            </div>
          )
        ) : (
          <div className="mt-4 flex justify-center gap-2">
            {dev
              ? <Button size="sm" onClick={() => void restartPreview().catch(() => {})}><RotateCw className="size-3.5" /> Restart preview</Button>
              : <Button size="sm" onClick={() => location.reload()}><RotateCw className="size-3.5" /> {problem === "disk-moved" ? "Reload" : problem === "sw-timeout" ? "Retry" : "Try again"}</Button>}
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setOpen((o) => (o === "log" ? null : "log"))}>
              {open === "log" ? "Hide boot log" : "Boot log"}
            </Button>
          </div>
        )}
        {note && <p className="mt-3 text-xs text-muted-foreground" role="status">{note}</p>}
        {open === "log" && <BootLogView compact className="mt-4 h-56 overflow-hidden rounded-md border text-left" />}
        {error && (
          <div className="mt-4 text-left">
            <button type="button" onClick={() => setOpen((o) => (o === "details" ? null : "details"))} className="mx-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ChevronRight className={cn("size-3 transition-transform", open === "details" && "rotate-90")} /> Details
            </button>
            {open === "details" && <pre className="mt-2 max-h-48 overflow-auto rounded-md border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{error}</pre>}
          </div>
        )}
      </div>
    </Center>
  );
}

export function BuildFailed({ errors, busy }: { errors: string; busy: boolean }) {
  const lane = useFactory((s) => s.lane);
  // The watchdog fixing it (a missing package being installed): say so instead.
  const fixing = useFactory((s) => (s.previewHealth === "restarting" ? s.previewNote : null));
  const [first, ...rest] = errors.trim().split("\n");
  return (
    <Center className="items-start pt-14">
      <div data-void-text className="w-full max-w-2xl">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-destructive" />
          <p className="text-title font-medium tracking-tight">Build error</p>
          <span className="ml-auto text-xs text-muted-foreground">{lane === "turbo" ? "Turbopack" : "Instant"}</span>
        </div>
        <p className="mt-1 text-ui text-muted-foreground">
          {fixing ? `${fixing}…` : busy ? "The agent sees it too." : "The agent can fix it."}
        </p>
        <div className="mt-4 overflow-hidden rounded-lg border">
          <div className="border-b bg-destructive/5 px-4 py-2.5 font-mono text-xs text-destructive">{first}</div>
          {rest.length > 0 && (
            <pre className="max-h-[50vh] overflow-auto bg-surface px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{rest.join("\n")}</pre>
          )}
        </div>
        <div className="mt-4 flex gap-2">
          {!fixing && <FixItButton error={errors} />}
          <Button size="sm" variant="outline" onClick={reload}>
            <RotateCw className="size-3.5" /> Rebuild
          </Button>
        </div>
      </div>
    </Center>
  );
}

/** The working page's width: the pane's, less the terminal (10rem) and the gap under the page. */
const WORK_WIDTH = "min(680px, 100cqw - 48px, (100cqh - 224px) / 0.62)";

/** The agent is at work and the page shows nothing yet: the scene builds a page (PaneScene), its commands in a terminal under it. */
export function Working(_props: { activity?: string; started?: number }) {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-4 px-6 py-10 [container-type:size]">
      {/* The terminal's room is kept from the start, so the page above never moves when it shows. */}
      <div data-scene-box className="relative shrink-0 [container-type:inline-size]" style={{ width: WORK_WIDTH, aspectRatio: "1 / 0.62" }}>
        <CodeGutter />
      </div>
      <WorkTerminal className="h-40 shrink-0" style={{ width: WORK_WIDTH }} />
      <span role="status" className="sr-only">Building</span>
    </div>
  );
}

/** next dev answered, but the page has shown nothing for a while (and the doctor's reloads didn't help). */
export function PageBlank({ route, onReload }: { route: string; onReload: () => void }) {
  const viewLog = () => window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: "linux", sub: "devserver" } }));
  const why = `The dev server answered, but ${route} shows nothing. An error in the page's code can leave it empty.`;
  return (
    <Center>
      <div data-void-text className="w-full max-w-md text-center">
        <div data-scene-mark className="mx-auto mb-6 size-24" />
        <p className="text-title font-medium tracking-tight">The page is empty</p>
        <p className="mt-1 text-ui text-balance text-muted-foreground" role="status">{why}</p>
        <div className="mt-4 flex justify-center gap-2">
          <FixItButton error={why} />
          <Button size="sm" variant="outline" onClick={onReload}><RotateCw className="size-3.5" /> Reload</Button>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={viewLog}>View log</Button>
        </div>
      </div>
    </Center>
  );
}

/**
 * The preview isn't running: the dev server refused (bridge.ts's page, with its error) or a
 * project with files of its own shows the starter. One line of why, Restart, the log, and the
 * raw error folded away. A faint still scatter behind it at most, nothing behind the text.
 */
export function PreviewStopped({ error, note, onRestart }: { error?: string; note?: string | null; onRestart: () => void }) {
  const [open, setOpen] = useState(false);
  // App.tsx opens the tab: Linux, its Dev server log.
  const viewLog = () => window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: "linux", sub: "devserver" } }));
  return (
    <Center>
      <div data-void-text className="w-full max-w-md text-center">
        <div data-scene-mark className="mx-auto mb-6 size-24" />
        <p className="text-title font-medium tracking-tight">Preview stopped</p>
        <p className="mt-1 text-ui text-muted-foreground" role="status">{note ? `The dev server isn't answering. ${note}.` : "The dev server isn't answering."}</p>
        <div className="mt-4 flex justify-center gap-2">
          <FixItButton error={[note ? `The dev server isn't answering. ${note}.` : "The dev server isn't answering.", error].filter(Boolean).join("\n\n")} />
          <Button size="sm" variant="outline" onClick={onRestart}><RotateCw className="size-3.5" /> Restart preview</Button>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={viewLog}>View log</Button>
        </div>
        {error && (
          <div className="mt-5 text-left">
            <button type="button" onClick={() => setOpen((o) => !o)} className="mx-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} /> Details
            </button>
            {open && <pre className="mt-2 max-h-48 overflow-auto rounded-md border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{error}</pre>}
          </div>
        )}
      </div>
    </Center>
  );
}

/** Nothing built yet: a frame where the app will show, the scene morphing through examples in it (IdleFrame). */
export function Idle({ viewing, device, kind }: { viewing: number | null; device?: IdleDevice | null; kind?: string }) {
  const route = useFactory((s) => s.route);
  const title = viewing !== null ? `Version ${viewing} is empty` : route === "/" ? "Nothing built yet" : `Nothing at ${route} yet`;
  return <IdleFrame title={title} note="Describe your app in the chat and it builds here." device={device} uis={uiSetOf(kind)} />;
}
