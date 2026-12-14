import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { BootLogView } from "./BootLog";
import { Button } from "@/components/ui/button";
import { attachPreview, clearNotice, reload, repairDisk, resetLinux, restartPreview, saveProjects, takeDiskHere, useFactory, type BootStep } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { useSeconds } from "./useElapsed";
import { PaneScene } from "./PaneScene";
import { IdleFrame, type IdleDevice } from "./IdleFrame";
import { BOOT_NOTE, BootStage } from "./BootStage";
import { CodeGutter } from "./CodeGutter";
import { WorkTerminal } from "./WorkTerminal";
import type { Outline, PaneMode } from "./paneField";
import { outlineOf } from "./paneOutline";
import { allowPilot } from "@/pilot";
import { previewQuietMs } from "@/bridge";
import { VoidScene } from "./VoidScene";
import { FixItButton } from "./FixItButton";
import { deviceFit, deviceStyle, insetRadius, screenInsets, setDeviceScale, useDeviceView } from "@/ui/previewDevice";
import { watchLayout } from "@/ui/popout";
import { RemotePointers } from "./collab/Pointers";
import { SessionBadge } from "./collab/People";
import { Spinner } from "@/components/ui/spinner";
import { CommentsLayer } from "./comments/CommentsLayer";
import { DesignSlot } from "./design/DesignSlot";
import { markOf } from "./wp/ProjectMark";
import { DEVICE_RADIUS, DeviceChrome } from "./DeviceChrome";
import { DeviceGrid } from "./DeviceGrid";
import { IosChrome } from "./IosChrome";
import { usePageTone } from "./usePageTone";
import { uiSetOf } from "./paneShapes";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";

const REDUCED = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Development only: `?preview=booting|idle|working|build-error|boot-error|disk-broken|disk-in-use|stopped` shows that state over the preview, to look at it. */
const FORCED = import.meta.env.DEV ? new URLSearchParams(location.search).get("preview") : null;
/** Development only: `?busy=1` acts as if a turn were running, to script a turn's writes. */
const DEV_BUSY = import.meta.env.DEV && new URLSearchParams(location.search).has("busy");
// [overlay, scene] pairs below are tuples, not lists: they take no key.
/* oxlint-disable react/jsx-key */
function forcedState(k: string, viewing: number | null): [React.ReactNode, PaneMode | null] {
  if (k === "booting") return [<Booting />, "boot"];
  if (k === "working") return [<Working activity="writing app/page.jsx" started={Date.now() - 23_000} />, "working"];
  if (k === "idle" || k === "empty") return [<Idle viewing={viewing} />, "idle"];
  if (k === "build-error") return [<BuildFailed errors={"Module not found: Can't resolve './Timer'\n  1 | import Timer from './Timer';\n> 2 | export default function Page() {\n    |                ^\n\nhttps://nextjs.org/docs/messages/module-not-found"} busy={false} />, "failed"];
  if (k === "boot-error") return [<BootFailed />, "failed"];
  if (k === "disk-broken" || k === "disk-in-use" || k === "disk-moved" || k === "sw-timeout") return [<BootFailed forced={k} />, "failed"];
  if (k === "stopped") return [<PreviewStopped error={"PtyError: kwtty: ECONNREFUSED: connect to 127.0.0.1:3000: Connection refused"} onRestart={reload} />, "failed"];
  return [null, null];
}
/* oxlint-enable react/jsx-key */

/** The pane's CSS size, measured before paint and kept as it changes (in whichever window it is in). */
function usePaneSize(ref: React.RefObject<HTMLDivElement | null>): [number, number] | null {
  const [size, setSize] = useState<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return; // hidden (a phone's other tab): keep the last size
      setSize((was) => (was && was[0] === w && was[1] === h ? was : [w, h]));
    };
    measure();
    return watchLayout(el, measure);
  }, [ref]);
  return size;
}

/** The app's preview: the iframe the Service Worker serves, the agent's cursor, and the states around them. */
export function PreviewPane() {
  const pane = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const phase = useFactory((s) => s.phase);
  // Once Linux is up, what's starting is the stack itself (its dev server, its first page): its logo
  // forms in the boot scene in place of the mark.
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  const loaded = useFactory((s) => s.frame.loaded);
  // A page that is still rendering reads as blank for a moment: wait before calling it empty.
  const rawBlank = useFactory((s) => s.frame.blank);
  const busy = useFactory((s) => s.busy) || DEV_BUSY;
  const buildError = useFactory((s) => s.buildError);
  const viewing = useFactory((s) => s.viewing);
  const activity = useFactory((s) => s.activity);
  // Touched: its files differ from the starter's (the factory diffs them, about 1 s after Linux
  // is up), a turn has made a version, or anyone has asked for anything.
  const touched = useFactory((s) => s.projectTouched || s.versions.length > 1 || s.chat.some((c) => c.kind === "user"));
  const health = useFactory((s) => s.previewHealth);
  const route = useFactory((s) => s.framePath);
  // What the watchdog is doing to bring it back ("Clearing the build cache"), or when it tries again.
  const note = useFactory((s) => s.previewNote);
  const [visible, setVisible] = useState(false);
  // The reveal (paneField.ts): the page's outline in points, held, then dissolved as the page comes up.
  // `until` null: still covering (a reload: the old page's outline until the new one has painted).
  const [reveal, setReveal] = useState<{ outline: Outline; until: number | null } | null>(null);
  const showing = useRef(false); // the app is on screen with no scene over it
  // Tablet or Phone: the iframe at that CSS width, centred in a light frame and scaled down when
  // the pane is narrower, so the page still lays out at the device's width. The cursor and the
  // overlays place themselves from the iframe's drawn rect and scale (pilot.ts toPane), so they follow it.
  const view = useDeviceView(kind);
  const paneSize = usePaneSize(pane);
  const fit = paneSize ? deviceFit(view, paneSize[0], paneSize[1]) : null;
  const device = fit ? deviceStyle(fit) : null;
  // On a device the page gets iOS's safe area, as in Safari: the status bar and the home
  // indicator sit on bars in the page's own colours, not over its content.
  const inset = fit && view.device !== "desktop" ? screenInsets(view.device, view.rotated) : null;
  const frameStyle = fit && inset && view.device !== "desktop" ? { ...deviceStyle(fit, 0, inset), borderRadius: insetRadius(DEVICE_RADIUS[view.device] - fit.bezel, inset) } : undefined;
  const tone = usePageTone(frame, !!inset);
  // The idle scene draws the examples on this device's screen.
  const idleDevice: IdleDevice | null = fit && view.device !== "desktop" ? { device: view.device, rotated: view.rotated, fit } : null;
  const scale = fit ? fit.scale : null;
  useEffect(() => { setDeviceScale(scale); }, [scale]);
  useEffect(() => () => setDeviceScale(null), []);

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
      try {
        f.contentWindow?.addEventListener("pagehide", () => {
          // A reload (or a route or version change) of a page on screen: its outline covers the
          // navigation, and morphs into the next page's once that one paints.
          const o = showing.current && !REDUCED ? outlineOf(f) : null;
          if (o) setReveal({ outline: o, until: null });
          setVisible(false);
        }, { once: true });
      } catch {}
    };
    f.addEventListener("load", onLoad);
    return () => { f.removeEventListener("load", onLoad); cancelAnimationFrame(raf); };
  }, []);

  let overlay: React.ReactNode = null;
  let scene: PaneMode | null = null;
  // The boot screen shows until the app's first load, and only once: a later reload of the
  // preview (the switch to Turbopack, a lane change) doesn't bring it back.
  const [wasShown, setShown] = useState(false);
  const shown = wasShown || (phase === "ready" && loaded);
  if (shown !== wasShown) setShown(shown);
  // The project built from its saved files while Linux starts (src/early.ts) is the app, not the boot screen.
  const early = useFactory((s) => s.early);
  const booting = !FORCED && !early && (phase === "booting" || (phase === "ready" && !loaded && !shown));
  const settled = useSettled(rawBlank && !booting && loaded, 1200);
  // The starter on screen is known, not a guess: no need to wait.
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name);
  const starter = useStarter(frame, loaded && !booting, name);
  // An untouched project has nothing to show yet: the idle scene, not the starter (or a stale route's 404).
  const touchedKnown = useFactory((s) => s.touchedKnown);
  const untouched = touchedKnown && !touched && viewing === null;
  // An error page mid-turn (a 4xx or 5xx: a page not written yet, a build that's half done): the
  // building scene, not the error; after the turn it is real and shows as the page. A page that
  // answers 2xx and paints shows straight away, mid-turn too.
  const errorPage = useErrorPage(frame, loaded && !booting);
  const blank = settled || starter || untouched || (errorPage && busy);
  // Until the first page has painted (or is known to be the starter), it is still starting:
  // the boot scene stays, and hands over to the page itself.
  // A paint that has held a moment: by then the starter check (every 150 ms) has had its look.
  const paintHeld = useSettled(visible && !booting, 200);
  const [wasPainted, setPainted] = useState(false);
  const painted = wasPainted || paintHeld;
  if (painted !== wasPainted) setPainted(painted);
  // Held until it is known whether the project has changes, so its page never flashes up first.
  const firstLoad = !FORCED && (!painted || !touchedKnown) && phase === "ready" && !blank;
  // The starter on screen from a next dev that answers is what the project's page is now (a few
  // of its files differ, not its page): nothing built yet, not a preview that stopped. A stale
  // page is the doctor's to reload (previewDoctor.ts).
  const starterUp = starter && health === "up";
  // A project with files of its own whose page shows nothing, from a next dev that answers: it is
  // loading while requests are in flight (a first compile can take a while), and while the doctor
  // still reloads it (8 s quiet, then 10 s later). Held empty past that, it is a blank page.
  const quiet = usePreviewQuiet(5000);
  const emptyPage = blank && !starterUp && touched && viewing === null && health === "up";
  const blankHeld = useSettled(emptyPage && quiet, 20_000);
  const loadingPage = emptyPage && !blankHeld;
  // next dev isn't up and the page shows nothing of the project's.
  const stopped = blank && !starterUp && touched && viewing === null && health !== "up";
  // The bridge's page for a dev server that refused (bridge.ts): next dev is still starting, restarting, or down.
  const down = usePreviewDown(frame, loaded);
  // That page with next dev back up: the doctor reloads it onto the server in a moment
  // (previewDoctor.ts). Still coming back, not stopped, unless it stays that way.
  const downHeld = useSettled(down !== null && health === "up", 12000);
  const recovering = down !== null && health === "up" && !downHeld;
  // Next's own error overlay in the page, kept hidden: mid-turn a build error is most likely
  // passing (a module the agent is about to write, a half-written file), so the coding scene
  // stays; after the turn it shows in our card. (check_preview still tells the agent.)
  const nextError = useNextOverlay(frame, loaded);
  const compileError = buildError ?? nextError;
  // next dev's health (the factory's watchdog restarts it when it dies; "down" once it gave up).
  const restarting = health === "restarting";
  // The word stays the one it came in with while the page comes back (recovering).
  const [wasWord, setLastWord] = useState<"Starting" | "Restarting">("Starting");
  const lastWord = health === "starting" ? "Starting" : restarting ? "Restarting" : wasWord;
  if (lastWord !== wasWord) setLastWord(lastWord);
  const bootWord = restarting || (recovering && lastWord === "Restarting") ? "Restarting" : "Starting";
  const restart = () => void restartPreview().catch(() => {});
  // The first load: Linux booting is "Starting" with its steps; once it is up, the dev server
  // starting is still "Starting", and the page compiling on a server that answers is "Loading".
  const firstWord = phase === "ready" && health === "up" ? "Loading" : "Starting";
  // Nothing built yet shows once the platform is up (Linux ready, next dev answering), never over its loading.
  const started = phase === "ready" && health === "up";
  // Not showing the project: the bridge's page for a refused request, or the starter (or nothing) in place of its files.
  const broken = down !== null || ((stopped || blankHeld) && !busy);
  // next dev on its way (starting, restarting, or up with the refused page not yet reloaded): loading, not stopped.
  const comingBack = broken && (health === "starting" || restarting || recovering);
  // The preview crashed or stopped while the agent works: most likely its own doing (a restart, a
  // half-written config), so the building scene, not the stopped card. After the turn it is real.
  const crashedMidTurn = busy && (broken || health === "down" || health === "restarting");
  // A state the page itself is not (booting, building, empty) handing over to the page: outline it first.
  const base: PaneMode | null = FORCED ? null : booting || firstLoad ? "boot" : phase === "error" || (compileError && !busy) ? "failed" : compileError || crashedMidTurn ? "working" : (loadingPage && !busy) || comingBack ? "boot" : broken || (health === "down" && blank) ? "failed" : blank ? (busy ? "working" : started ? "idle" : "boot") : null;
  // The last state shown before the page (booting, building, empty), held over the preview until the
  // page has painted, however long it compiles, so the scene goes straight from it to the outline.
  // Once the page has painted it lets go, and `was` keeps what it held for the outline below.
  const [hold, setHold] = useState<{ before: PaneMode | null; was: PaneMode | null }>({ before: null, was: null });
  const nextHold = base !== null ? { before: base === "failed" ? null : base, was: null }
    : !visible ? { before: hold.before, was: null }
    : hold.before !== null ? { before: null, was: hold.before }
    : hold;
  if (nextHold.before !== hold.before || nextHold.was !== hold.was) setHold(nextHold);
  const before = nextHold.before;
  const handingOver = base === null && !visible && before !== null && !REDUCED;
  const onPainted = useEffectEvent(() => {
    if (reveal?.until === null || (hold.was && !REDUCED)) {
      const o = outlineOf(frame.current);
      if (!o) { setReveal(null); return; }
      setReveal({ outline: o, until: Date.now() + (reveal?.until === null ? 600 : 700) });
    }
  });
  useEffect(() => { if (base === null && visible) onPainted(); }, [base, visible]);
  useEffect(() => {
    if (!reveal) return;
    // A page that never comes back doesn't leave the cover up: the states take over after 8 s.
    const t = setTimeout(() => setReveal(null), reveal.until === null ? 8000 : Math.max(0, reveal.until - Date.now()));
    return () => clearTimeout(t);
  }, [reveal]);
  // Something else to show (an error, a build, an empty page): that wins, from the outline.
  if (base !== null && reveal && reveal.until !== null) setReveal(null);
  // The stack's logo forms once Linux is up; the line under it names the stack.
  const stack = phase === "ready" ? (isFrameworkKind(kind) ? FRAMEWORKS[kind].label : "Next.js") : undefined;
  // What the dev server is doing (installing packages, trying again) while the first page waits on it.
  const serverNote = phase === "ready" && health !== "up" ? note : null;
  /* oxlint-disable react/jsx-key -- [overlay, scene] tuples */
  if (FORCED) [overlay, scene] = forcedState(FORCED, viewing);
  else if (reveal && base === null) [overlay, scene] = [null, "reveal"];
  else if (handingOver) [overlay, scene] = [null, before];
  else if (booting || firstLoad) [overlay, scene] = [<Booting word={firstWord} stack={stack} note={serverNote} />, "boot"];
  else if (phase === "error") [overlay, scene] = [<BootFailed />, "failed"];
  else if (compileError && busy) [overlay, scene] = [<Working activity={DEV_BUSY ? "writing app/set-view.jsx" : undefined} />, "working"];
  else if (compileError) [overlay, scene] = [<BuildFailed errors={compileError} busy={busy} />, "failed"];
  else if (crashedMidTurn) [overlay, scene] = [<Working />, "working"];
  // next dev is on its way (still starting, or the watchdog is restarting it): the loading state.
  else if (comingBack) [overlay, scene] = [<Booting word={bootWord} note={note} stack={stack} />, "boot"];
  else if (loadingPage && !busy) [overlay, scene] = [<Booting word="Loading" stack={stack} />, "boot"];
  // The server answered and the page is still empty: say that, not that the server is down.
  else if (blankHeld && down === null && !busy) [overlay, scene] = [<PageBlank route={route} onReload={reload} />, "failed"];
  else if (broken || (health === "down" && blank)) [overlay, scene] = [<PreviewStopped error={down ?? undefined} note={health === "down" ? note : null} onRestart={restart} />, "failed"];
  else if (blank && busy) [overlay, scene] = [<Working />, "working"];
  else if (blank && !started) [overlay, scene] = [<Booting word={firstWord} stack={stack} note={serverNote} />, "boot"];
  else if (blank) [overlay, scene] = [<Idle viewing={viewing} device={idleDevice} kind={kind} />, "idle"];
  /* oxlint-enable react/jsx-key */
  // The agent's cursor only over the app: over the build's own scene it would point at nothing.
  const onApp = !scene && visible && phase === "ready";
  useEffect(() => { showing.current = onApp; allowPilot(onApp); }, [onApp]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={pane} id="preview-pane" className={cn("relative min-h-0 flex-1 overflow-hidden", device ? "bg-surface" : "bg-background")}>
        {fit && view.device !== "desktop" && <DeviceChrome device={view.device} rotated={view.rotated} fit={fit} shown={!scene} />}
        {/* oxlint-disable-next-line react/iframe-missing-sandbox -- the preview is the visitor's own app, read same-origin (outlines, Next's overlay, the pilot) */}
        <iframe
          id="preview"
          ref={frame}
          title="App preview"
          style={frameStyle}
          className={cn(
            "absolute bg-background transition-opacity ease-out",
            device ? "origin-center border-0" : "inset-0 size-full border-0",
            visible ? "opacity-100 duration-300" : "opacity-0 duration-100",
          )}
        />
        {fit && view.device !== "desktop" && !scene && <IosChrome device={view.device} rotated={view.rotated} fit={fit} over="app" tone={tone} />}
        {/* Pins on the page; only over the app itself, never over a scene. */}
        <CommentsLayer hidden={!!scene || !visible || phase !== "ready"} />
        <RemotePointers />
        <SessionBadge />
        {/* While a page is loading and the frame is still hidden: never an empty pane. */}
        <VoidScene active={!FORCED && !booting && phase === "ready" && !visible && !scene} />
        {/* Boot, nothing built yet, the agent at work, an error: one scene that morphs between them. */}
        <PaneScene mode={scene} logo={phase === "ready" ? markOf(kind).path : null} word="" activity={FORCED === "working" ? "writing app/page.jsx" : DEV_BUSY ? "writing app/set-view.jsx" : activity} outline={reveal?.outline ?? null} />
        {/* Only while the device shows (the app, or the examples on its screen): not behind boot or work. */}
        {fit && view.device !== "desktop" && (!scene || scene === "idle") && <DeviceGrid fit={fit} />}
        {/* Each state's words fade in over the scene's morph rather than cutting in. */}
        {overlay && <div key={scene ?? "none"} className="absolute inset-0 z-20 animate-in fade-in duration-700 ease-out">{overlay}</div>}
        {!scene && <DesignSlot />}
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
 * not the starter, whatever its layout says. Older disks: the starter's exact text. Another
 * stack's starter (src/frameworks.ts HERO): the project's name over its one line, nothing else.
 */
function isStarter(f: HTMLIFrameElement | null, name?: string): boolean {
  try {
    const doc = f?.contentDocument;
    if (!doc?.body) return false;
    const text = doc.body.innerText.replace(/\s+/g, " ").trim().toLowerCase();
    if (doc.documentElement.hasAttribute("data-v0id-starter")) return text === "" && !doc.body.querySelector("img, svg, canvas, video, input, button, textarea, select, iframe");
    if (text === STARTER_TEXT) return true;
    const hero = `${(name?.trim() || "My app").replace(/\s+/g, " ")} edit the files and this page updates.`.toLowerCase();
    return text === hero && !doc.body.querySelector("img, video, input, textarea, select, iframe");
  } catch {
    return false;
  }
}

function useStarter(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean, name?: string) {
  const [starter, setStarter] = useState(false);
  if (!on && starter) setStarter(false);
  useEffect(() => {
    if (!on) return;
    const look = () => setStarter(isStarter(frame.current, name));
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 150);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on, name]);
  return starter;
}

/** `value` once it has held for `ms`; false straight away when it turns false. */
function useSettled(value: boolean, ms: number) {
  const [settled, setSettled] = useState(false);
  if (!value && settled) setSettled(false);
  useEffect(() => {
    if (!value) return;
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
 * Linux starting: the mark forming out of the points, and the word under it in points too, over a
 * transparent DOM copy of it (its box is the glyphs'; screen readers read it). No timer: the
 * moving points say it is working; a step shows, as one line, only once it has failed or is stuck.
 */
/** The line under the scene's word: what it is doing now. Each new line fades up into place. */
const NOTE = BOOT_NOTE;
/** A boot line the scene draws in points: the text here is invisible and only places them. */
const SCENE_LINE = "text-heading leading-7 font-medium tracking-tight text-transparent select-none";

/**
 * Linux or the dev server starting (word "Starting"/"Restarting"), or the page loading ("Loading"):
 * the mark and the word, and under them what it is waiting on and for how long.
 */
function Booting({ word = "Starting", note, stack }: { word?: string; note?: string | null; stack?: string }) {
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
  return (
    <BootStage word={word}>
      {waiting && (
        <p data-void-text="tight" className={NOTE}>
          {waiting === "disk-lock" ? "Linux is open in another tab of this browser" : "Waiting for the preview to start"}
        </p>
      )}
      {!waiting && note && <p key={note} data-scene-word role="status" className={SCENE_LINE}>{note}</p>}
      {!waiting && !note && stuck && (
        <p data-void-text="tight" className={cn(NOTE, "flex items-center gap-1.5")}>
          <StepIcon step={stuck} />
          {stuck.label} · {stuck.state === "error" ? "failed" : "waiting"}
          <span aria-hidden>·</span>
          <Button variant="quiet" size="inline" onClick={() => setLog((o) => !o)}>{log ? "Hide log" : "Boot log"}</Button>
        </p>
      )}
      {/* Simple lines are the scene's own words, in points (PaneScene reads them here): the DOM copy only sets their place and size. */}
      {!waiting && !note && !stuck && stack && <p data-scene-word className={SCENE_LINE}>Booting {stack}</p>}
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
function BootFailed({ forced }: { forced?: "disk-broken" | "disk-in-use" | "disk-moved" | "sw-timeout" }) {
  const error = useFactory((s) => s.error) ?? (forced ? "DiskBrokenError: EXT4-fs (wdb): bad geometry: block count exceeds size of device" : "");
  const problem = useFactory((s) => s.bootProblem) ?? forced ?? null;
  const [open, setOpen] = useState<"log" | "details" | null>(null);
  const [busy, setBusy] = useState<"repair" | "save" | "reset" | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { why, dev } = problem === "disk-broken"
    ? { why: "The saved disk is damaged. Your projects can still be copied off it.", dev: false }
    : problem === "disk-in-use"
      ? { why: "Linux is running in another tab of this browser.", dev: false }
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
        <div data-scene-mark className="mx-auto mb-6 size-24" />
        <p className="text-title font-medium tracking-tight">Linux couldn't start</p>
        <p className="mt-1 text-ui text-balance text-muted-foreground">{why}</p>
        {problem === "disk-in-use" ? (
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" onClick={useHere} disabled={busy !== null}>{spin("repair")} {busy === "repair" ? "Moving it here…" : "Use it here"}</Button>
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

function BuildFailed({ errors, busy }: { errors: string; busy: boolean }) {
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
function Working(_props: { activity?: string; started?: number }) {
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
function PageBlank({ route, onReload }: { route: string; onReload: () => void }) {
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
function PreviewStopped({ error, note, onRestart }: { error?: string; note?: string | null; onRestart: () => void }) {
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

/**
 * Next's dev overlay in the frame (its <nextjs-portal>): always hidden (the dialog and the issues
 * pill), since the pane has its own states for errors. Returns the error it would show, or null.
 */
function useNextOverlay(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [error, setError] = useState<string | null>(null);
  if (!on && error !== null) setError(null);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v: string | null = null;
      try {
        const doc = frame.current?.contentDocument;
        if (doc?.head && !doc.getElementById("v0id-no-next-overlay")) {
          const st = doc.createElement("style");
          st.id = "v0id-no-next-overlay";
          st.textContent = "nextjs-portal { display: none !important; }";
          doc.head.appendChild(st);
        }
        const root = doc?.querySelector("nextjs-portal")?.shadowRoot;
        const dialog = root?.querySelector<HTMLElement>("[data-nextjs-dialog], [data-nextjs-dialog-overlay], [data-nextjs-dialog-content], [role=dialog]");
        if (dialog) v = (dialog.textContent ?? "").trim().slice(0, 2000) || "Build error";
      } catch {}
      setError((e) => (e === v ? e : v));
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return error;
}

/** The page's HTTP status (its navigation entry), or 0 when the browser doesn't say. */
function statusOf(w: Window | null | undefined): number {
  const nav = w?.performance.getEntriesByType("navigation")[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
  return nav?.responseStatus ?? 0;
}

/**
 * Whether the preview shows an error instead of the app: a 4xx or 5xx answer (a build error, a
 * page not written yet), Next's built-in 404 (its `.next-error-h1` heading) or Vite's error
 * overlay. A 2xx page is the app. Looked at every 300 ms.
 */
function useErrorPage(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [hit, setHit] = useState(false);
  if (!on && hit) setHit(false);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v = false;
      try {
        const doc = frame.current?.contentDocument;
        v = statusOf(frame.current?.contentWindow) >= 400
          || doc?.querySelector(".next-error-h1")?.textContent?.trim() === "404"
          || !!doc?.querySelector("vite-error-overlay");
      } catch {}
      setHit(v);
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return hit;
}

/** Whether the preview has had no request in flight for `ms` (src/bridge.ts), looked at twice a second. */
function usePreviewQuiet(ms: number) {
  const [quiet, setQuiet] = useState(true);
  useEffect(() => {
    const t = setInterval(() => setQuiet(previewQuietMs() >= ms), 500);
    return () => clearInterval(t);
  }, [ms]);
  return quiet;
}

/** The error text when the frame shows the bridge's page for a dev server that refused (bridge.ts), else null. */
function usePreviewDown(frame: React.RefObject<HTMLIFrameElement | null>, on: boolean) {
  const [down, setDown] = useState<string | null>(null);
  if (!on && down !== null) setDown(null);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      let v: string | null = null;
      try {
        const doc = frame.current?.contentDocument;
        if (doc?.documentElement.hasAttribute("data-v0id-preview-down")) v = doc.getElementById("v0id-preview-error")?.textContent ?? "";
      } catch {}
      setDown(v);
    };
    look();
    // A new page is looked at as soon as it loads, not up to a poll later (a stale answer flips the scene).
    const f = frame.current;
    f?.addEventListener("load", look);
    const t = setInterval(look, 300);
    return () => { clearInterval(t); f?.removeEventListener("load", look); };
  }, [frame, on]);
  return down;
}

/** Nothing built yet: a frame where the app will show, the scene morphing through examples in it (IdleFrame). */
function Idle({ viewing, device, kind }: { viewing: number | null; device?: IdleDevice | null; kind?: string }) {
  const route = useFactory((s) => s.route);
  const title = viewing !== null ? `Version ${viewing} is empty` : route === "/" ? "Nothing built yet" : `Nothing at ${route} yet`;
  return <IdleFrame title={title} note="Describe your app in the chat and it builds here." device={device} uis={uiSetOf(kind)} />;
}
