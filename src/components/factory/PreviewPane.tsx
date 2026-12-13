import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, Loader2, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { BootLogView } from "./BootLog";
import { Button } from "@/components/ui/button";
import { attachPreview, clearNotice, reload, useFactory, type BootStep } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useElapsed, useSeconds } from "./useElapsed";
import { PaneScene, preloadPaneScene } from "./PaneScene";
import type { PaneMode } from "./paneField";
import { VoidScene } from "./VoidScene";

/** Development only: `?preview=booting|working|empty|build-error|boot-error` shows that state over the preview, to look at it. */
const FORCED = import.meta.env.DEV ? new URLSearchParams(location.search).get("preview") : null;
function forcedState(k: string, viewing: number | null): [React.ReactNode, PaneMode | null] {
  if (k === "booting") return [<Booting />, null];
  if (k === "working") return [<Working activity="writing app/page.jsx" started={Date.now() - 23_000} />, "working"];
  if (k === "empty") return [<EmptyPage viewing={viewing} />, "empty"];
  if (k === "build-error") return [<BuildFailed errors={"Module not found: Can't resolve './Timer'\n  1 | import Timer from './Timer';\n> 2 | export default function Page() {\n    |                ^\n\nhttps://nextjs.org/docs/messages/module-not-found"} busy={false} />, "failed"];
  if (k === "boot-error") return [<BootFailed />, "failed"];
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
  // The untouched starter is known, not a guess: the empty state shows over it at once.
  const starter = useStarter(frame, loaded && !booting);
  const blank = settled || starter;
  useEffect(() => { if (booting) preloadPaneScene(); }, [booting]);
  if (FORCED) [overlay, scene] = forcedState(FORCED, viewing);
  else if (booting) overlay = <Booting />;
  else if (phase === "error") [overlay, scene] = [<BootFailed />, "failed"];
  else if (buildError) [overlay, scene] = [<BuildFailed errors={buildError} busy={busy} />, "failed"];
  else if (blank && busy) [overlay, scene] = [<Working />, "working"];
  else if (blank) [overlay, scene] = [<EmptyPage viewing={viewing} />, "empty"];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={pane} id="preview-pane" className="relative min-h-0 flex-1 overflow-hidden bg-background">
        <iframe
          id="preview"
          ref={frame}
          title="App preview"
          className={cn("absolute inset-0 size-full border-0 bg-background transition-opacity ease-out", visible ? "opacity-100 duration-300" : "opacity-0 duration-100")}
        />
        {/* Only while Linux boots: once it's up, the instant preview shows right away. */}
        {/* Also while a page is loading and the frame is still hidden: never an empty pane. */}
        <VoidScene active={booting || FORCED === "booting" || (!FORCED && phase === "ready" && !visible)} />
        {/* The states after boot: their ground and points, one scene that morphs between them. */}
        <PaneScene mode={scene} />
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
 * Linux starting: the ∅ forming out of the points (VoidScene) and one line under it. The time
 * shows after 5 s; after 10 s, or when a step fails, the steps and the boot log too.
 */
function Booting() {
  const steps = useFactory((s) => s.steps).filter((s) => s.id !== "turbo");
  const [t0] = useState(() => Date.now());
  const secs = useSeconds(t0);
  const [log, setLog] = useState(false);
  const long = secs > 10 || steps.some((s) => s.state === "error");
  return (
    <Center>
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <div data-void-anchor className="mb-9 size-36" />
        <div data-void-text className="flex flex-col items-center">
          <p className="text-[15px] font-medium tracking-tight">
            <span className="text-shimmer">Starting</span>
            {secs >= 5 && <span className="font-normal text-muted-foreground tabular-nums"> · {Math.floor(secs)}s</span>}
          </p>
          {/* As tall as the empty state's subline and Reload, so its ∅ sits where this one forms and the handover doesn't move it. */}
          {!long && <div aria-hidden className="h-[4.6rem]" />}
          {long && (
            <>
              <ol className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[12.5px] animate-in fade-in">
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

function EmptyPage({ viewing }: { viewing: number | null }) {
  const route = useFactory((s) => s.route);
  return (
    <Center>
      <div className="flex max-w-xs flex-col items-center text-center">
        {/* The scene's ∅ drifts here. */}
        <div data-scene-mark className="mb-9 size-36" />
        <div data-void-text className="flex flex-col items-center">
          <p className="text-[15px] font-medium tracking-tight">{route === "/" ? "Nothing here yet" : `Nothing at ${route} yet`}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {viewing !== null ? `Version ${viewing} is empty.` : "Describe an app in the chat."}
          </p>
          <Button className="mt-4 text-muted-foreground" size="sm" variant="ghost" onClick={reload}>
            <RotateCw className="size-3.5" /> Reload
          </Button>
        </div>
      </div>
    </Center>
  );
}
