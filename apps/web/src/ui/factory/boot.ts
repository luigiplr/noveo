// Booting the factory: the preview's Service Worker, Linux, the open project with its Chat and
// versions, the first build and next dev; and the actions of the card shown when Linux can't
// start.
import { listenForPreview } from "@/bridge";
import { buildInstant } from "@/instant";
import { packagesKept, rememberPackages } from "@/early";
import { bootLinux, fetchApp } from "@/linux";
import * as linux from "@/linux";
import { setRelayUp } from "../settings";
import { relayAvailable } from "@/net";
import { refreshCatalogue } from "../catalogue";
import { loadCredentials } from "../chatgpt";
import { loadSignIns } from "../oauth";
import { installGuides } from "../fxEnvironment";
import { syncInstructions } from "@/projectInstructions";
import { urlProject } from "@/projectUrl";
import { chatLoadedFor, loadChat } from "./chatLoad";
import { adoptNext, instantAnswer, leaveInstant, refreshTouched, show, showEarly, takeHeldRoute } from "./preview";
import { refreshProjects } from "./projectList";
import { getState, markLinuxUp, prefs, set, step } from "./store";
import { listenForLaunches } from "./launch";
import { agentModule } from "./turn";
import { liveSource, openHistory } from "./versions";

/**
 * The damaged-disk card's actions (state.bootProblem === "disk-broken"):
 * - repairDisk(): copies the projects off the disk, drops this browser's copy of it and
 *   reloads; the projects are put back on the next boot. Never resolves (the page reloads).
 * - saveProjects(): the projects as a .tar.gz Blob (also kept for the next boot), to download.
 * - resetLinux(): drops this browser's copy of the disk, projects included unless saved first,
 *   and reloads (confirm first). Chats and versions in IndexedDB are kept.
 */
export const repairDisk = () => linux.repairDisk();
export const saveProjects = () => linux.saveProjects();
export const resetLinux = () => linux.resetLinux();
/** For "disk-in-use": asks the other tab to let go of Linux's disk, then reloads this one with it (rejects if it doesn't within 20 s). */
export const takeDiskHere = () => linux.takeDiskHere();
// This page gave its disk to another tab ("Move it here" there): it has no Linux now.
linux.onDiskReleased(() => set({ phase: "error", bootProblem: "disk-moved", error: "Linux moved to another tab of this browser. Reload to use it here again (the other tab then stops)." }));

export async function start() {
  // The installed app's launches: a .zip opened or shared with it, a project link (./launch.ts).
  listenForLaunches();
  // The Chat reads its transcript at once, for the project open last time: it needs only
  // IndexedDB, not Linux (which tells which project is open, and corrects this if it changed).
  // The project in the address (/app/<id>, src/projectUrl.ts) comes first.
  const lastProject = urlProject() ?? prefs.get<string | null>("project", null);
  if (lastProject) { set({ projectId: lastProject }); void loadChat(); }
  // The project switcher shows the list from last time at once; Linux corrects it when it's up.
  const lastList = prefs.get<linux.Project[]>("projects", []);
  if (lastList.length && !getState().projects.length) set({ projects: lastList.map((p) => ({ ...p, elsewhere: false })) });
  // Whether ChatGPT and the other sign-ins (src/ui/oauth) are signed in, read from IndexedDB.
  // Their status isn't in the store, so a fresh settings object makes the setup card and
  // model picker look again once they're read; until then a reload showed "Sign in".
  void Promise.all([loadCredentials().catch(() => null), loadSignIns()])
    .then(() => set((s) => ({ settings: { ...s.settings } })));
  // Model requests read this per request (sourceFetch), so the Chat and fx carry on as it changes.
  void relayAvailable().then((up) => setRelayUp(up));
  const t00 = performance.now();
  try {
    step("sw", { state: "active" });
    if (!("serviceWorker" in navigator)) throw new Error("Service Workers are unavailable in this browser.");
    // Bounded: a Service Worker that fails to install never makes `ready` resolve.
    const swTimeout = <T,>(p: Promise<T>, what: string) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error(`The preview's Service Worker did not ${what} within 20 s. Retry, or reload with the cache cleared.`), { name: "ServiceWorkerTimeout" })), 20_000))]);
    const slowSw = setTimeout(() => set({ bootWaiting: "service-worker" }), 2000);
    try {
      await swTimeout(navigator.serviceWorker.register("/preview-sw.js", { scope: "/" }), "register");
      await swTimeout(navigator.serviceWorker.ready, "start");
    } finally {
      clearTimeout(slowSw);
      set({ bootWaiting: null });
    }
    // On a first visit the worker activates, then claims this page: wait for that, so the
    // disk is read through it (sw/disk-sw.js) and not stitched by the Worker.
    if (!navigator.serviceWorker.controller) await new Promise((r) => { navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }); setTimeout(r, 3000); });
    listenForPreview(instantAnswer, (r) =>
      fetchApp(r.path, { method: r.method, headers: r.headers, body: r.body && r.method !== "GET" && r.method !== "HEAD" ? r.body : undefined, redirect: "manual" }),
    );
    navigator.serviceWorker.startMessages();
    step("sw", { state: "done", ms: Math.round(performance.now() - t00) });
    showEarly();

    const t0 = performance.now();
    step("kernel", { state: "active" });
    await bootLinux((phase, detail) => set({ bootWaiting: phase === "waiting" && detail === "disk-lock" ? "disk-lock" : null }));
    set({ bootWaiting: null });
    // The disk was found damaged and rebuilt by itself before this boot (src/linux.ts autoRepair).
    const repaired = linux.takeRepairNote();
    if (repaired) set({ notice: repaired });
    step("kernel", { state: "done", ms: Math.round(performance.now() - t0) });
    set({ linuxReady: true, bootMs: Math.round(performance.now() - t0) });
    markLinuxUp();
    linux.onPreviewHealth((h, note) => {
      const was = getState().previewHealth;
      set({ previewHealth: h, previewNote: note ?? null });
      // Brought back by the watchdog: load the preview on it again.
      if (h === "up" && was === "restarting" && getState().lane === "turbo" && getState().viewing === null) void show(takeHeldRoute(), true);
    });
    refreshTouched();
    // Files written outside the agent and the editor (a shell, fx) count too.
    linux.onFilesChanged(() => { refreshTouched(); leaveInstant(); });
    // next dev now, so the preview runs on it as soon as it can (a restored snapshot has it running already).
    void adoptNext(true);
    // The rest of the guest's setup waits for next dev to answer (a minute at most): each is
    // processes on the emulated CPU, which next dev's start needs more.
    const devUp = linux.nextIsPaused() ? Promise.resolve() : Promise.race([linux.startNext().catch(() => {}), new Promise((r) => setTimeout(r, 60_000))]);
    void devUp.then(() => {
      // fx's guide to this machine, and the project's AGENTS.md about the project only (fxEnvironment.ts).
      void installGuides().catch((e) => console.warn("[factory] could not put the guides in place", e));
      // noveo-mcp: Noveo's tools and MCP servers for every harness in Linux (src/mcp/guestBridge.ts).
      void import("@/mcp/guestBridge").then((m) => m.addGuestMcp()).catch((e) => console.warn("[factory] noveo-mcp:", e));
      // The guides catalogue is needed here and on a turn, not in the shell's startup path.
      void import("@/skillsCatalog").then((m) => m.syncUserSkills()).catch((e) => console.warn("[factory] could not put the added guides on the disk", e));
    });

    await refreshProjects();
    void syncInstructions(getState().projectId ?? "default").catch(() => {});
    // Already read for this project before Linux was up: only read again if it is another one.
    if (chatLoadedFor() !== getState().projectId) await loadChat();

    // Beside the first build, not before it: git runs on the emulated CPU.
    void openHistory();
    const t1 = performance.now();
    step("build", { state: "active" });
    await show(prefs.get("route", "/"));
    step("build", { state: "done", ms: Math.round(performance.now() - t1) });
    set({ phase: "ready" });
    // Prices and release dates are only needed later. Fetch the daily catalogue at idle instead of competing
    // with the shell and Linux's boot set on a cold visit.
    (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 5000)))(() => void refreshCatalogue(), { timeout: 30_000 });
    // A restored snapshot can go straight to Turbopack, with no in-tab build this visit: build
    // once when idle, so the next visit's early preview has the packages (src/early.ts).
    if (!packagesKept()) (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 3000)))(() => { if (!packagesKept()) void buildInstant(liveSource).then((b) => (b.ok ? rememberPackages() : undefined)).catch(() => {}); }, { timeout: 15_000 });
    // The first turn's code, fetched and parsed while nothing else is going on.
    (window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 2000)))(() => void agentModule().catch(() => {}), { timeout: 10_000 });

  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    const name = err instanceof Error ? err.name : "";
    const bootProblem = name === "DiskBrokenError" ? "disk-broken" : name === "DiskInUseError" ? "disk-in-use" : name === "ServiceWorkerTimeout" ? "sw-timeout" : null;
    set((s) => ({ chatReady: true, phase: "error", error: message, bootProblem, projectId: s.projectId ?? "default", steps: s.steps.map((x) => (x.state === "active" ? { ...x, state: "error" } : x)) }));
  }
}
