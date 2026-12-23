import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { attachPreview, clearNotice, reload, restartPreview, projectKind, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { PaneScene } from "./PaneScene";
import type { IdleDevice } from "./IdleFrame";
import type { Outline, PaneMode } from "./paneField";
import { outlineOf } from "./paneOutline";
import { allowPilot } from "@/pilot";
import { VoidScene } from "./VoidScene";
import { deviceFit, deviceStyle, insetRadius, screenInsets, setDeviceScale, useDeviceView } from "@/ui/previewDevice";
import { watchLayout } from "@/ui/popout";
import { RemotePointers } from "./collab/Pointers";
import { CommentsLayer } from "./comments/CommentsLayer";
import { DesignSlot } from "./design/DesignSlot";
import { MarkupBar } from "./MarkupBar";
import { RemotePicks } from "./collab/RemotePicks";
import { markOf } from "./wp/ProjectMark";
import { DEVICE_RADIUS, DeviceChrome } from "./DeviceChrome";
import { DeviceGrid } from "./DeviceGrid";
import { IosChrome } from "./IosChrome";
import { usePageTone } from "./usePageTone";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";
import { BootFailed, Booting, BuildFailed, Idle, PageBlank, PreviewStopped, Working } from "./PreviewStates";
import { useErrorOverlay, useErrorPage, usePreviewDown, usePreviewQuiet, useSettled, useStarter } from "./previewFrameWatch";

const REDUCED = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Development only: `?preview=booting|idle|working|build-error|boot-error|disk-broken|disk-in-use|stopped` shows that state over the preview, to look at it. */
const FORCED = import.meta.env.DEV ? new URLSearchParams(location.search).get("preview") : null;
/**
 * The idle scene over a project nothing has been built in yet ("Nothing built yet", the points
 * morphing through example apps, PreviewStates' Idle). Off: the dev server's own page shows, the
 * starter included. Kept so it can come back by turning this on.
 */
const IDLE_EXAMPLES = false;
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
  /** The pane and, when there's room, the design panel docked beside it. */
  const row = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const phase = useFactory((s) => s.phase);
  // Once Linux is up, what's starting is the stack itself (its dev server, its first page): its logo
  // forms in the boot scene in place of the mark.
  const kind = useFactory(projectKind);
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
  // Linux's start has its own screen (LinuxTakeover): from then on the scene forms the stack's logo.
  const linuxUp = useFactory((s) => s.linuxReady);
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
  // An untouched project has nothing to show yet: the idle scene, not the starter (or a stale route's 404),
  // while IDLE_EXAMPLES is on. Off, the starter is the page.
  const touchedKnown = useFactory((s) => s.touchedKnown);
  const untouched = touchedKnown && !touched && viewing === null;
  // An error page mid-turn (a 4xx or 5xx: a page not written yet, a build that's half done): the
  // building scene, not the error; after the turn it is real and shows as the page. A page that
  // answers 2xx and paints shows straight away, mid-turn too.
  const errorPage = useErrorPage(frame, loaded && !booting);
  const blank = settled || (IDLE_EXAMPLES && (starter || untouched)) || (errorPage && busy);
  // Until the first page has painted (or is known to be the starter), it is still starting:
  // the boot scene stays, and hands over to the page itself.
  // A paint that has held a moment: by then the starter check (every 150 ms) has had its look.
  const paintHeld = useSettled(visible && !booting, 200);
  const [wasPainted, setPainted] = useState(false);
  const painted = wasPainted || paintHeld;
  if (painted !== wasPainted) setPainted(painted);
  // Held until it is known whether the project has changes, so its page never flashes up before the idle scene.
  const firstLoad = !FORCED && (!painted || (IDLE_EXAMPLES && !touchedKnown)) && phase === "ready" && !blank;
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
  // Next's or Vite's own error overlay in the page, kept hidden: mid-turn a build error is most likely
  // passing (a module the agent is about to write, a half-written file), so the page stays as it
  // last worked; after the turn it shows in our card. (check_preview still tells the agent.)
  const overlayError = useErrorOverlay(frame, loaded);
  const compileError = buildError ?? overlayError;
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
  // The frame holds a page that rendered: it stays on screen while the agent works, through a
  // compile error or a restart (hot reload leaves the last good page up). Only a page that is
  // empty, an error or refused makes way for the building scene.
  const pageStands = painted && loaded && !blank && down === null;
  // The preview crashed or stopped while the agent works: most likely its own doing (a restart, a
  // half-written config), so the building scene, not the stopped card. After the turn it is real.
  const crashedMidTurn = busy && (broken || ((health === "down" || restarting) && !pageStands));
  const errorMidTurn = !!compileError && busy && !pageStands;
  // A state the page itself is not (booting, building, empty) handing over to the page: outline it first.
  const base: PaneMode | null = FORCED ? null : booting || firstLoad ? "boot" : phase === "error" || (compileError && !busy) ? "failed" : errorMidTurn || crashedMidTurn ? "working" : (loadingPage && !busy) || comingBack ? "boot" : broken || (health === "down" && blank) ? "failed" : blank ? (busy ? "working" : started ? "idle" : "boot") : null;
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
  else if (errorMidTurn) [overlay, scene] = [<Working activity={DEV_BUSY ? "writing app/set-view.jsx" : undefined} />, "working"];
  else if (compileError && !busy) [overlay, scene] = [<BuildFailed errors={compileError} busy={busy} />, "failed"];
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
      <div ref={row} className="relative flex min-h-0 flex-1">
      <div ref={pane} id="preview-pane" className={cn("relative min-h-0 min-w-0 flex-1 overflow-hidden", device ? "bg-surface" : "bg-background")}>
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
        <RemotePicks hidden={!!scene || !visible || phase !== "ready"} />
        <RemotePointers />
        {/* While a page is loading and the frame is still hidden: never an empty pane. */}
        <VoidScene active={!FORCED && !booting && phase === "ready" && !visible && !scene} />
        {/* Boot, nothing built yet, the agent at work, an error: one scene that morphs between them. */}
        <PaneScene mode={scene} logo={linuxUp ? markOf(kind).path : null} word="" activity={FORCED === "working" ? "writing app/page.jsx" : DEV_BUSY ? "writing app/set-view.jsx" : activity} outline={reveal?.outline ?? null} />
        {/* Only while the device shows (the app, or the examples on its screen): not behind boot or work. */}
        {fit && view.device !== "desktop" && (!scene || scene === "idle") && <DeviceGrid fit={fit} />}
        {/* Each state's words fade in over the scene's morph rather than cutting in. */}
        {overlay && <div key={scene ?? "none"} className="absolute inset-0 z-20 animate-in fade-in duration-700 ease-out">{overlay}</div>}
        {!scene && <MarkupBar />}
        <Toast />
      </div>
      {!scene && <DesignSlot row={row} />}
      </div>
    </div>
  );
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
