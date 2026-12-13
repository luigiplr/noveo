import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, Loader2, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { BootLogView } from "./BootLog";
import { Button } from "@/components/ui/button";
import { attachPreview, clearNotice, reload, restartPreview, useFactory, type BootStep } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useElapsed, useSeconds } from "./useElapsed";
import { PaneScene } from "./PaneScene";
import type { PaneMode } from "./paneField";
import { VoidScene } from "./VoidScene";

/** Development only: `?preview=booting|idle|working|build-error|boot-error|stopped` shows that state over the preview, to look at it. */
const FORCED = import.meta.env.DEV ? new URLSearchParams(location.search).get("preview") : null;
function forcedState(k: string, viewing: number | null): [React.ReactNode, PaneMode | null] {
  if (k === "booting") return [<Booting />, "boot"];
  if (k === "working") return [<Working activity="writing app/page.jsx" started={Date.now() - 23_000} />, "working"];
  if (k === "idle" || k === "empty") return [<Idle viewing={viewing} />, "idle"];
  if (k === "build-error") return [<BuildFailed errors={"Module not found: Can't resolve './Timer'\n  1 | import Timer from './Timer';\n> 2 | export default function Page() {\n    |                ^\n\nhttps://nextjs.org/docs/messages/module-not-found"} busy={false} />, "failed"];
  if (k === "boot-error") return [<BootFailed />, "failed"];
  if (k === "stopped") return [<PreviewStopped error={"PtyError: kwtty: ECONNREFUSED: connect to 127.0.0.1:3000: Connection refused"} onRestart={reload} />, "failed"];
  return [null, null];
}

/** The app's preview: the iframe the Service Worker serves, the agent's cursor, and the states around them. */
export function PreviewPane() {
  const pane = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const phase = useFactory((s) => s.phase);
  const loaded = useFactory((s) => s.frame.loaded);
  // A page that is still rendering reads as blank for a moment: wait before calling it empty.
  const rawBlank = useFactory((s) => s.frame.blank);
  const busy = useFactory((s) => s.busy);
  const buildError = useFactory((s) => s.buildError);
  const viewing = useFactory((s) => s.viewing);
  const activity = useFactory((s) => s.activity);
  // Touched: a turn has made a version past the starter's, or anyone has asked for anything.
  // (state.projectTouched, the factory's diff against the starter, reads true on a fresh
  // project for now; add it here once it doesn't.)
  const touched = useFactory((s) => s.versions.length > 1 || s.chat.some((c) => c.kind === "user"));
  const health = useFactory((s) => s.previewHealth);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const f = frame.current!;
    attachPreview(pane.current!, f);
    // Keys pressed in the app don't reach this page: pass on the pane shortcuts.
    const forward = () => {
      try {
        f.contentWindow?.addEventListener("keydown", (e) => {
          const pane = (e.metaKey || e.ctrlKey) && e.shiftKey && /^[fp]$/.test(e.key.toLowerCase());
          if (!pane && e.key !== "Escape") return;
          if (pane) e.preventDefault();
          (f.ownerDocument.defaultView ?? window).dispatchEvent(new KeyboardEvent("keydown", { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }));
        }, true);
      } catch {}
    };
    // Each page fades in once it has painted, and dips out quickly when it navigates away,
    // so a reload or the switch to Turbopack is a soft crossfade, not a flash.
    let raf = 0;
    const onLoad = () => {
      forward();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      try { f.contentWindow?.addEventListener("pagehide", () => setVisible(false), { once: true }); } catch {}
    };
    f.addEventListener("load", onLoad);
    return () => { f.removeEventListener("load", onLoad); cancelAnimationFrame(raf); };
  }, []);

  let overlay: React.ReactNode = null;
  let scene: PaneMode | null = null;
  // The boot screen shows until the app's first load, and only once: a later reload of the
  // preview (the switch to Turbopack, a lane change) doesn't bring it back.
  const shown = useRef(false);
  if (phase === "ready" && loaded) shown.current = true;
  const booting = !FORCED && (phase === "booting" || (phase === "ready" && !loaded && !shown.current));
  const settled = useSettled(rawBlank && !booting && loaded, 1200);
  // The starter on screen is known, not a guess: no need to wait.
  const starter = useStarter(frame, loaded && !booting);
  const blank = settled || starter;
  // Until the first page has painted (or is known to be the starter), it is still starting:
  // the boot scene stays, and hands over to the page itself.
  const painted = useRef(false);
  if (visible && !booting) painted.current = true;
  const firstLoad = !FORCED && !painted.current && phase === "ready" && !blank;
  // A project with files of its own that shows the starter, or nothing, has a preview that stopped.
  const stopped = blank && touched && viewing === null;
  // The bridge's page for a dev server that refused (bridge.ts): next dev is still starting, restarting, or down.
  const down = usePreviewDown(frame, loaded);
  // next dev's health (the factory's watchdog restarts it when it dies; "down" once it gave up).
  const restarting = health === "restarting";
  const restart = () => void restartPreview().catch(() => {});
  // Not showing the project: the bridge's page for a refused request, or the starter (or nothing) in place of its files.
  const broken = down !== null || (stopped && !busy);
  if (FORCED) [overlay, scene] = forcedState(FORCED, viewing);
  else if (booting || firstLoad) [overlay, scene] = [<Booting />, "boot"];
  else if (phase === "error") [overlay, scene] = [<BootFailed />, "failed"];
  else if (buildError) [overlay, scene] = [<BuildFailed errors={buildError} busy={busy} />, "failed"];
  // next dev is on its way (still starting, or the watchdog is restarting it): the loading state.
  else if (broken && (health === "starting" || health === "restarting")) [overlay, scene] = [<Booting word={restarting ? "Restarting" : "Starting"} />, "boot"];
  else if (broken || (health === "down" && blank)) [overlay, scene] = [<PreviewStopped error={down ?? undefined} onRestart={restart} />, "failed"];
  else if (blank && busy) [overlay, scene] = [<Working />, "working"];
  else if (blank) [overlay, scene] = [<Idle viewing={viewing} />, "idle"];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={pane} id="preview-pane" className="relative min-h-0 flex-1 overflow-hidden bg-background">
        <iframe
          id="preview"
          ref={frame}
          title="App preview"
          className={cn("absolute inset-0 size-full border-0 bg-background transition-opacity ease-out", visible ? "opacity-100 duration-300" : "opacity-0 duration-100")}
        />
        {/* While a page is loading and the frame is still hidden: never an empty pane. */}
        <VoidScene active={!FORCED && !booting && phase === "ready" && !visible && !scene} />
        {/* Boot, nothing built yet, the agent at work, an error: one scene that morphs between them. */}
        <PaneScene mode={scene} word={restarting ? "Restarting" : "Starting"} activity={FORCED === "working" ? "writing app/page.jsx" : activity} />
        {overlay && <div className="absolute inset-0 z-20">{overlay}</div>}
        <Toast />
      </div>
    </div>
  );
}

/** The starter's text before the disk marks it (lower case, spaces collapsed). */
const STARTER_TEXT = "ready describe an app to build it here. it runs on linux in this tab, with next.js, turbopack and tailwind.";

/**
 * Whether the preview shows the project's untouched starter. The baked starter's root layout
 * carries `data-v0id-starter` on <html> and its page is empty; a page with anything on it is
 * not the starter, whatever its layout says. Older disks: the starter's exact text.
 */
function isStarter(f: HTMLIFrameElement | null): boolean {
  try {
    const doc = f?.contentDocument;
    if (!doc?.body) return false;
    const text = doc.body.innerText.replace(/\s+/g, " ").trim().toLowerCase();
    if (doc.documentElement.hasAttribute("data-v0id-starter")) return text === "" && !doc.body.querySelector("img, svg, canvas, video, input, button, textarea, select, iframe");
    return text === STARTER_TEXT;
  } catch {
    return false;
  }
}

function useStarter(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [starter, setStarter] = useState(false);
  useEffect(() => {
    if (!on) { setStarter(false); return; }
    const look = () => setStarter(isStarter(frame.current));
    look();
    const t = setInterval(look, 150);
    return () => clearInterval(t);
  }, [frame, on]);
  return starter;
}

/** `value` once it has held for `ms`; false straight away when it turns false. */
function useSettled(value: boolean, ms: number) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) { setSettled(false); return; }
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** The factory's notes (Turbopack ready, a lane that isn't) as sonner toasts. */
function Toast() {
  const notice = useFactory((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    toast(notice);
    clearNotice();
  }, [notice]);
  return null;
}

function Center({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("grid size-full place-items-center overflow-auto p-8", className)}>{children}</div>;
}

/**
 * Linux starting: the ∅ forming out of the points, and the word under it in points too (the
 * scene's; the DOM keeps it for screen readers). The time shows after 5 s; after 10 s, or when a
 * step fails, the steps and the boot log too.
 */
function Booting({ word = "Starting" }: { word?: string }) {
  const steps = useFactory((s) => s.steps).filter((s) => s.id !== "turbo");
  const [t0] = useState(() => Date.now());
  const secs = useSeconds(t0);
  const [log, setLog] = useState(false);
  const long = secs > 10 || steps.some((s) => s.state === "error");
  return (
    <Center>
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <div data-scene-mark className="mb-7 size-36" />
        <div data-scene-word className="h-11 w-64">
          <span className="sr-only" role="status">{word}</span>
        </div>
        <div data-void-text className="flex min-h-5 flex-col items-center">
          <p className={cn("text-xs text-muted-foreground tabular-nums transition-opacity duration-500", secs >= 5 ? "opacity-100" : "opacity-0")}>{Math.floor(secs)} s</p>
          {long && (
            <>
              <ol className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[12.5px] animate-in fade-in">
                {steps.map((s) => (
                  <li key={s.id} className={cn("flex items-center gap-1.5", s.state === "pending" ? "text-muted-foreground" : "text-foreground")}>
                    <StepIcon step={s} />
                    {s.label}
                  </li>
                ))}
              </ol>
              <button onClick={() => setLog((o) => !o)} className="mt-3 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                {log ? "Hide boot log" : "Boot log"}
              </button>
              {log && <BootLogView compact className="mt-2 h-56 w-[min(28rem,calc(100vw-4rem))] overflow-hidden rounded-md border text-left" />}
            </>
          )}
        </div>
      </div>
    </Center>
  );
}

function StepIcon({ step }: { step: BootStep }) {
  return (
    <span className="grid size-3.5 shrink-0 place-items-center">
      {step.state === "done" && <Check className="size-3.5 text-ok" />}
      {step.state === "active" && <Loader2 className="size-3.5 animate-spin" />}
      {step.state === "pending" && <span className="size-1.5 rounded-full bg-border" />}
      {step.state === "error" && <CircleAlert className="size-3.5 text-destructive" />}
    </span>
  );
}

function LogToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div className="mt-6">
      <button onClick={onToggle} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} /> {open ? "Hide boot log" : "Show boot log"}
      </button>
      {open && <BootLogView compact className="mt-2 h-64 overflow-hidden rounded-md border" />}
    </div>
  );
}

function StepRow({ step }: { step: BootStep }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
        {step.state === "done" && <Check className="size-3.5 text-ok" />}
        {step.state === "active" && <Loader2 className="size-3.5 animate-spin text-foreground" />}
        {step.state === "pending" && <span className="size-1.5 rounded-full bg-border" />}
        {step.state === "error" && <CircleAlert className="size-3.5 text-destructive" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={cn("text-[13px]", step.state === "pending" ? "text-muted-foreground" : "text-foreground")}>{step.label}</span>
          {step.ms !== undefined && <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{fmtMs(step.ms)}</span>}
        </div>
      </div>
    </li>
  );
}

const fmtMs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

function BootFailed() {
  const error = useFactory((s) => s.error);
  const steps = useFactory((s) => s.steps);
  const [log, setLog] = useState(true);
  return (
    <Center>
      <div data-void-text className="w-full max-w-md">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-destructive" />
          <p className="text-[15px] font-medium tracking-tight">Linux didn't start</p>
        </div>
        <pre className="mt-3 rounded-md border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">{error}</pre>
        <ol className="mt-5 space-y-3">{steps.filter((s) => s.id !== "turbo").map((s) => <StepRow key={s.id} step={s} />)}</ol>
        <LogToggle open={log} onToggle={() => setLog((o) => !o)} />
        <Button className="mt-6" size="sm" variant="outline" onClick={() => location.reload()}>
          <RotateCw className="size-3.5" /> Reload the page
        </Button>
      </div>
    </Center>
  );
}

function BuildFailed({ errors, busy }: { errors: string; busy: boolean }) {
  const lane = useFactory((s) => s.lane);
  const [first, ...rest] = errors.trim().split("\n");
  return (
    <Center className="items-start pt-14">
      <div data-void-text className="w-full max-w-2xl">
        <div className="flex items-center gap-2">
          <CircleAlert className="size-4 text-destructive" />
          <p className="text-[15px] font-medium tracking-tight">Build error</p>
          <span className="ml-auto text-xs text-muted-foreground">{lane === "turbo" ? "Turbopack" : "Instant"}</span>
        </div>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {busy ? "The agent sees it too." : "Ask the agent to fix it."}
        </p>
        <div className="mt-4 overflow-hidden rounded-lg border">
          <div className="border-b bg-destructive/5 px-4 py-2.5 font-mono text-[12.5px] text-destructive">{first}</div>
          {rest.length > 0 && (
            <pre className="max-h-[50vh] overflow-auto bg-surface px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{rest.join("\n")}</pre>
          )}
        </div>
        <Button className="mt-4" size="sm" variant="outline" onClick={reload}>
          <RotateCw className="size-3.5" /> Rebuild
        </Button>
      </div>
    </Center>
  );
}

/** The agent is at work and the page shows nothing yet: the scene builds a page (PaneScene), and this says what the agent is doing. */
function Working(props: { activity?: string; started?: number }) {
  const storeActivity = useFactory((s) => s.activity);
  const storeStarted = useFactory((s) => s.turnStartedAt);
  const activity = props.activity ?? storeActivity;
  const elapsed = useElapsed(props.started ?? storeStarted);
  return (
    <div className="flex size-full flex-col items-center justify-center gap-9 px-6 py-10 [container-type:size]">
      {/* Where the page is built: as wide as fits, the activity line still in view below it. */}
      <div data-scene-box className="shrink-0" style={{ width: "min(680px, 100cqw - 48px, (100cqh - 150px) / 0.62)", aspectRatio: "1 / 0.62" }} />
      <div data-void-text className="flex max-w-[min(28rem,100%)] min-w-0 items-center gap-2.5 text-xs">
        <span className="relative flex size-2 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-agent/60" />
          <span className="relative inline-flex size-2 rounded-full bg-agent" />
        </span>
        <span className="shrink-0 text-foreground">Building…</span>
        <span className="min-w-0 truncate text-muted-foreground">{activity ? `· ${activity}` : ""}</span>
        <span className="shrink-0 pl-1 font-mono text-muted-foreground tabular-nums">{elapsed}</span>
      </div>
    </div>
  );
}

/**
 * The preview isn't running: the dev server refused (bridge.ts's page, with its error) or a
 * project with files of its own shows the starter. One line of why, Restart, the log, and the
 * raw error folded away. A faint still scatter behind it at most, nothing behind the text.
 */
function PreviewStopped({ error, onRestart }: { error?: string; onRestart: () => void }) {
  const [open, setOpen] = useState(false);
  // App.tsx opens the tab: Linux, its Dev server log.
  const viewLog = () => window.dispatchEvent(new CustomEvent("v0id:open-tab", { detail: { tab: "linux", sub: "devserver" } }));
  return (
    <Center>
      <div data-void-text className="w-full max-w-md text-center">
        <p className="text-[15px] font-medium tracking-tight">Preview stopped</p>
        <p className="mt-1 text-[13px] text-muted-foreground">The dev server isn't answering.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button size="sm" onClick={onRestart}><RotateCw className="size-3.5" /> Restart preview</Button>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={viewLog}>View log</Button>
        </div>
        {error && (
          <div className="mt-5 text-left">
            <button onClick={() => setOpen((o) => !o)} className="mx-auto flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} /> Details
            </button>
            {open && <pre className="mt-2 max-h-48 overflow-auto rounded-md border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{error}</pre>}
          </div>
        )}
      </div>
    </Center>
  );
}

/** The error text when the frame shows the bridge's page for a dev server that refused (bridge.ts), else null. */
function usePreviewDown(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [down, setDown] = useState<string | null>(null);
  useEffect(() => {
    if (!on) { setDown(null); return; }
    const look = () => {
      let v: string | null = null;
      try {
        const doc = frame.current?.contentDocument;
        if (doc?.documentElement.hasAttribute("data-v0id-preview-down")) v = doc.getElementById("v0id-preview-error")?.textContent ?? "";
      } catch {}
      setDown(v);
    };
    look();
    const t = setInterval(look, 300);
    return () => clearInterval(t);
  }, [frame, on]);
  return down;
}

/**
 * Nothing built yet: the scene morphs through kinds of app, each named under it in points (the
 * DOM keeps a line for screen readers), and one line of DOM says what to do.
 */
function Idle({ viewing }: { viewing: number | null }) {
  const route = useFactory((s) => s.route);
  return (
    <div className="flex size-full flex-col items-center justify-center gap-4 px-6 py-10 [container-type:size]">
      <div data-scene-box className="shrink-0" style={{ width: "min(560px, 100cqw - 64px, (100cqh - 190px) / 0.62)", aspectRatio: "1 / 0.62" }} />
      <div data-scene-caption className="mt-2 h-10 w-[min(28rem,100%)]">
        <span className="sr-only">{route === "/" ? "Nothing here yet" : `Nothing at ${route} yet`}</span>
      </div>
      <p data-void-text className="text-[13px] text-muted-foreground">
        {viewing !== null ? `Version ${viewing} is empty.` : route === "/" ? "Describe an app in the chat." : `Nothing at ${route} yet. Describe it in the chat.`}
      </p>
    </div>
  );
}
