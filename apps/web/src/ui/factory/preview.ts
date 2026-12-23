// The preview: its frame and what it shows (the in-tab build or the dev server, live files or
// a version), next dev taken on once it is up, the runtime errors the page reports, and the
// preview following each write.
import { previewQuietMs, type Answer } from "@/bridge";
import { buildInstant, shellHtml, type BuildResult } from "@/instant";
import { earlySource, rememberPackages } from "@/early";
import { fetchApp, startNext } from "@/linux";
import * as linux from "@/linux";
import { mountPilot } from "@/pilot";
import { watchConsole } from "@/pilotDevtools";
import { watchPreviewFrame } from "../previewDoctor";
import { refreshProjects } from "./projectList";
import { getState, prefs, set, sleep, step, type Lane } from "./store";
import { liveSource, versionSource, viewingVersion } from "./versions";

let iframe: HTMLIFrameElement;
let pane: HTMLElement;

/** Ends the wait for a load in a frame that has left the page: its load event never comes. */
let frameGone = () => {};

/** The preview's pane and frame, each time they mount: a window crossing the phone width makes new ones. */
export function attachPreview(paneEl: HTMLElement, frameEl: HTMLIFrameElement) {
  if (iframe === frameEl) return;
  const first = !iframe;
  const at = getState().framePath;
  pane = paneEl;
  iframe = frameEl;
  frameGone();
  mountPilot(pane, iframe);
  iframe.addEventListener("load", () => {
    set({ frame: { loaded: true, blank: isBlank() }, framePath: currentRoute() });
    watchFrame();
    // Plugins' preview styles go back in, and their preview:load hooks hear of it (src/plugins/previewAccess.ts).
    void import("@/plugins/previewAccess").then((m) => m.previewLoaded(currentRoute())).catch(() => {});
  });
  if (first) watchPreview();
  else void show(at, true);
}

/** What looks after whichever frame is mounted, for the page's life. */
function watchPreview() {
  // A frame left on the refused page, or not going through the Service Worker, reloads by itself.
  watchPreviewFrame({
    frame: () => iframe,
    health: () => getState().previewHealth,
    // Not while next dev is stopped on purpose (a WordPress project, or the project went to another tab).
    onTurbo: () => getState().linuxReady && getState().lane === "turbo" && getState().viewing === null && !linux.nextIsPaused(),
    blank: () => getState().frame.blank && getState().projectTouched && !getState().busy,
    quietMs: previewQuietMs,
    answers: () => fetchApp("/preview", { method: "HEAD", signal: AbortSignal.timeout(30_000) }).then((r) => (void r.arrayBuffer().catch(() => {}), true), () => false),
    reload: () => show(undefined, true),
    log: (l) => console.info("[recover]", l),
  });
  // A React page renders after its load event, and the agent's writes change it: look again.
  setInterval(() => {
    if (!getState().frame.loaded) return;
    const blank = isBlank();
    if (blank !== getState().frame.blank) set({ frame: { loaded: true, blank } });
  }, 700);
}

/** Nothing a person would see: no text and no media. */
export function isBlank(): boolean {
  try {
    const doc = iframe.contentDocument;
    if (!doc?.body) return true;
    if (doc.body.innerText.trim()) return false;
    for (const el of doc.body.querySelectorAll("img, svg, canvas, video, input, button, textarea, select, iframe")) {
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** The preview's pane and frame, for the element picker (src/ui/inspect.ts). */
export const previewFrame = () => (iframe ? { pane, iframe } : null);

/** The route the panel is on, without the lane's prefix. */
export function currentRoute(): string {
  try {
    const p = iframe.contentWindow?.location.pathname ?? "";
    for (const base of ["/preview", "/instant"]) if (p === base || p.startsWith(base + "/")) return p.slice(base.length) || "/";
  } catch {}
  return "/";
}

// Runtime errors from the panel: it is same-origin, so its window is watched directly;
// the instant shell also posts them.
let runtimeErrors: string[] = [];
const recordError = (s: string) => runtimeErrors.push(s.slice(0, 2000));
window.addEventListener("message", (e) => {
  if (iframe && e.source === iframe.contentWindow && e.data?.type === "instant-error") recordError(`${e.data.kind}: ${e.data.message}`);
});
function watchFrame() {
  try {
    const w = iframe.contentWindow as (Window & typeof globalThis & { __factoryWatched?: boolean }) | null;
    if (!w || w.__factoryWatched) return;
    w.__factoryWatched = true;
    watchConsole(w);
    // The address field (App.tsx PreviewToolbar) follows the app's own navigation, not only loads.
    const sync = () => { const p = currentRoute(); if (p !== getState().framePath) set({ framePath: p }); };
    for (const k of ["pushState", "replaceState"] as const) {
      const f = w.history[k];
      w.history[k] = function (this: History, ...a: Parameters<History["pushState"]>) { f.apply(this, a); sync(); };
    }
    w.addEventListener("popstate", sync);
    w.addEventListener("error", (e) => recordError(`error: ${(e.error && e.error.stack) || e.message}`));
    w.addEventListener("unhandledrejection", (e) => recordError(`unhandledrejection: ${(e.reason && e.reason.stack) || e.reason}`));
    const ce = w.console.error;
    w.console.error = (...a: unknown[]) => {
      const text = a.map(String).join(" ");
      // The HMR socket cannot reach the guest through the Service Worker; the panel reloads instead.
      if (!/webpack-hmr|turbopack-hmr|WebSocket/i.test(text)) recordError(`console.error: ${text}`);
      ce.apply(w.console, a);
    };
  } catch {}
}

// --- lanes and showing the app -------------------------------------------------------
export function setLane(next: Lane) {
  if (next === "turbo" && !getState().turboReady) {
    set({ notice: "Turbopack is still starting." });
    return;
  }
  prefs.set("lane", next);
  set({ lane: next, notice: null });
  void show();
}

let build: BuildResult | undefined;
let buildVersion = 0;
let showTimer: number | undefined;
/** The in-tab build is of the live files (not a saved version). */
let instantLive = false;

export function instantAnswer(path: string): Answer {
  if (path.startsWith("/instant/__bundle.js.map")) {
    return { status: build?.ok && build.map ? 200 : 404, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: build?.ok ? build.map ?? "" : "" };
  }
  if (path.startsWith("/instant/__bundle.js")) {
    return { status: 200, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" }, body: build?.ok ? build.js : "" };
  }
  return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: shellHtml(build, buildVersion) };
}

function load(src: string): Promise<void> {
  runtimeErrors = [];
  const loaded = new Promise<void>((r) => { frameGone = r; iframe.addEventListener("load", () => r(), { once: true }); });
  iframe.src = src;
  return Promise.race([loaded, sleep(120_000).then(() => {})]);
}

let touchedTimer: number | undefined;
/** Re-reads state.projectTouched (debounced; a `diff` against ~/.factory/starter in the guest). */
export function refreshTouched() {
  clearTimeout(touchedTimer);
  // A check that fails shows the page rather than the examples: a project's own page is never hidden.
  touchedTimer = window.setTimeout(() => void linux.projectTouched().then((t) => set({ projectTouched: t, touchedKnown: true }), () => set({ projectTouched: true, touchedKnown: true })), 400);
}

/**
 * Restarts the preview's next dev and reloads the preview on it; resolves once it answers
 * (rejects if it keeps exiting: state.previewHealth is then "down").
 */
export async function restartPreview(): Promise<void> {
  await linux.restartPreview();
  set({ turboReady: true, lane: "turbo" });
  await show(undefined, true);
}

let chain = Promise.resolve();
/** A route show() held back while next dev restarted: loaded when it is up (takeHeldRoute). */
let heldRoute: string | null = null;
export function takeHeldRoute(): string | undefined {
  const at = heldRoute ?? undefined;
  heldRoute = null;
  return at;
}
/**
 * Shows the app: a saved version (instant), or the live files in the lane chosen. In the
 * Turbopack lane the open page hot-reloads over the guest WebSocket, so it is loaded again
 * only on a route change, a lane or version switch, or `force` (the user's rebuild).
 */
export function show(at?: string, force = false): Promise<void> {
  chain = chain.then(async () => {
    // A WordPress project shows in its own pane (src/wp/), not on next dev.
    if (!getState().linuxReady || !iframe || linux.nextIsPaused()) return;
    const route = at ?? currentRoute();
    const tail = route === "/" ? "" : route;
    const v = viewingVersion();
    // The in-tab build only knows a root Next.js app: another framework or a workspace app waits for its dev server.
    if ((v || getState().lane === "instant") && (linux.devKind() !== "next" || linux.devWorkdir())) return;
    if (v || getState().lane === "instant") {
      const next = await buildInstant(v ? versionSource(v) : liveSource);
      if (next.ok && !v) void rememberPackages();
      // The early preview's page is this same build: keep it rather than reload it.
      const same = !force && getState().early && next.ok && build?.ok && next.js === build.js && next.css === build.css && route === currentRoute();
      // Mid-turn, a build that fails leaves the page as it last worked: the next write most likely mends it.
      const keep = !next.ok && !v && getState().busy && route === currentRoute() && onInstantPage();
      build = next;
      instantLive = !v;
      if (same) return set({ route, location: `instant · ${next.ms} ms`, buildError: null });
      buildVersion++;
      prefs.set("route", route);
      set({
        route,
        location: build.ok ? `instant · ${build.ms} ms` : "instant · build failed",
        buildError: build.ok ? null : build.errors,
      });
      if (keep) return;
      await load("/instant" + tail + "?v=" + buildVersion);
    } else {
      prefs.set("route", route);
      let onTurbo = false;
      try { onTurbo = (iframe.contentWindow?.location.pathname ?? "").startsWith("/preview"); } catch {}
      // A page the in-tab build made is the same page: it stays until something changes (leaveInstant).
      if (!force && (onTurbo || onInstantPage()) && route === currentRoute()) {
        set({ route, buildError: null });
        return;
      }
      // next dev is on its way back (a project switch restarts it): loading now would show the
      // bridge's "down" page. The frame loads at this route once it answers (onPreviewHealth).
      if (linux.previewRestarting()) {
        heldRoute = route;
        set({ route, buildError: null });
        return;
      }
      const t0 = performance.now();
      // Vite-based dev servers serve their base path with its slash only ("did you mean /preview/?").
      await load("/preview" + (tail || (linux.devKind() === "next" ? "" : "/")));
      set({ route, buildError: null, location: `next dev --turbopack · ${Math.round(performance.now() - t0)} ms` });
    }
  }).catch((e) => console.error("[factory] show", e));
  return chain;
}
/** The frame shows a page the in-tab build made of the live root Next.js app (not next dev's). */
function onInstantPage(): boolean {
  // Another framework has no in-tab build. In particular, don't keep the previous Next project's
  // early page when Expo's Metro server comes up: its real preview must replace that page now.
  if (linux.devKind() !== "next" || linux.devWorkdir()) return false;
  try { return instantLive && !!build?.ok && (iframe?.contentWindow?.location.pathname ?? "").startsWith("/instant"); } catch { return false; }
}
/** On Turbopack with the in-tab build's page still showing (adoptNext kept it): next dev's page now, once the writes settle. */
export function leaveInstant() {
  if (getState().lane !== "turbo" || getState().viewing !== null || !onInstantPage()) return;
  clearTimeout(showTimer);
  showTimer = window.setTimeout(() => void show(undefined, true), 150);
}
let adopting = false;
/**
 * Starts next dev (`start`, at boot: the preview as soon as it can be), or takes it on once it
 * listens (after a shell command: one connect). The preview then runs on it, and the watchdog
 * and snapshots start. startNext() adopts a server already listening (a restored snapshot).
 */
export async function adoptNext(start = false) {
  if (adopting || getState().turboReady || !getState().linuxReady || linux.nextIsPaused()) return;
  adopting = true;
  try {
    if (!start && !(await linux.nextIsUp())) return;
    step("turbo", { state: "active" });
    set({ turboStartedAt: Date.now() });
    const ms = await startNext();
    step("turbo", { state: "done", ms });
    set({ turboReady: true, turboMs: ms, lane: "turbo" });
    // Even mid-turn: until now the preview shows the early build or nothing, and after this the
    // dev server's hot reload is what moves it (a page the in-tab build made stays, see show()).
    if (getState().viewing === null) await show();
  } catch (err) {
    // next dev did not come up (it kept exiting): say so, with the error state's Restart.
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    set((s) => ({ phase: "error", error: message, steps: s.steps.map((x) => (x.id === "turbo" ? { ...x, state: "error" } : x)) }));
  } finally {
    adopting = false;
  }
}
/** While Linux boots: the open project from its saved files, when it builds (src/early.ts). Queued before show(). */
/**
 * The frame off the app while its files are swapped (another project opening, or this one going
 * to another tab): left on it, Next's client reloads onto the half-swapped app and shows its 404,
 * or keeps asking a dev server that has stopped. opened() loads it again. Returns the route it was on.
 */
export function parkPreview(): string {
  const route = currentRoute();
  if (iframe && getState().lane === "turbo") iframe.src = "about:blank";
  return route;
}

export function showEarly() {
  chain = chain.then(async () => {
    const id = getState().projectId;
    if (!id || !iframe || getState().linuxReady) return;
    // Only a Next.js app can be built early in the tab (a WordPress site or another framework can't).
    const { readList } = await import("@/projects");
    const meta = (await readList()).find((p) => p.id === id);
    if ((meta?.kind && meta.kind !== "next") || meta?.workdir) return;
    const src = await earlySource(id);
    if (!src || getState().linuxReady) return;
    const b = await buildInstant(src);
    if (!b.ok || getState().linuxReady) return;
    const route = prefs.get("route", "/");
    build = b;
    instantLive = true;
    buildVersion++;
    set({ route, early: true, location: `instant · ${b.ms} ms` });
    await load("/instant" + (route === "/" ? "" : route) + "?v=" + buildVersion);
  }).catch((e) => console.warn("[factory] early preview", e));
}
/** After a file write: the Instant lane rebuilds once the writes settle; Turbopack hot-reloads by itself. */
let touchTimer: number | undefined;
export const changed = () => {
  set((s) => ({ filesRev: s.filesRev + 1 }));
  refreshTouched();
  linux.nudgePreview();
  clearTimeout(touchTimer);
  // The project's files are saved outside the disk (src/projects.ts) right after a write settles,
  // so another tab or a closed one never misses it.
  touchTimer = window.setTimeout(() => void linux.touchProject?.().then(refreshProjects).catch(() => {}), 300);
  if (getState().lane === "turbo" && getState().viewing === null) return leaveInstant();
  clearTimeout(showTimer);
  showTimer = window.setTimeout(() => void show(), 150);
};

/** The Files tab saved or removed a file: the same as an agent's write. */
export const fileChanged = () => changed();

/** Reloads the preview as it is (the user's rebuild). */
export const reload = () => void show(undefined, true);
/** Opens a page of the app from the address field: loaded even when it's already there, as a browser does. */
export const openRoute = (path: string) => void show("/" + path.trim().replace(/^\/+/, ""), true);

/** The frame's document (throws before the preview is attached, as reading the frame did). */
export const frameDocument = () => iframe.contentDocument;
/** The runtime errors the page reported since it last loaded. */
export const runtimeErrorsSeen = () => runtimeErrors;
/** The in-tab build the preview shows, or showed last. */
export const currentBuild = () => build;
