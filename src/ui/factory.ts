// The factory's behaviour, without the views: booting Linux and the preview, the lanes,
// versions, check_preview, and a Chat turn with the agent. It is main.ts's old wiring
// behind a small store that the React views read (useFactory) and call.
import { useSyncExternalStore } from "react";
import { projectName } from "@/projectNames";
// The agent (libfx, the MCP SDK, ajv, zod) loads with the first turn, not the page: see send().
import type { AgentPair, AgentUi, ModelRoute } from "@/agent";
import type { BrowserMcp } from "@/mcp/browserServer";
import { listenForPreview, previewQuietMs, previewRequests, type Answer } from "@/bridge";
import { buildInstant, shellHtml, type BuildResult, type Source } from "@/instant";
import { earlySource, packagesKept, rememberPackages } from "@/early";
import { bootLinux, exec, fetchApp, listFiles, nextLog, readFile, startNext, writeFile } from "@/linux";
import { moveTo, mountPilot, rest, say } from "@/pilot";
import { watchPreviewFrame } from "./previewDoctor";
import { loadVersions, saveVersions } from "@/store";
import * as linux from "@/linux";
import { repairBaseUrl } from "./baseUrl";
import { ANTHROPIC_BROWSER, headerRecord, loadSettings, modelLabel, presetOf, problems, saveSettings, setRelayUp, type ModelSettings } from "./settings";
import { viaRelay, viaTunnel } from "./modelNetwork";
import { newTurn, onModelRetry, retryNote, takeModelTrouble, type ModelTrouble } from "@/modelRetry";
import { netFetch, relayAvailable } from "@/net";
import { kv } from "./kv";
import { guidesPrompt, syncUserSkills } from "@/skillsCatalog";
import { agentConfigKey } from "@/agentConfig";
import { costOf, formatUsd, refreshPrices, type Cost } from "./prices";
import { finishedHistory, readCheckpoint, sameTurn, type FxHistory } from "./fxSync";
import { checkpointOf, drawnOf, fxItems, inStep, readConversation, runningActivity, writeConversation, type CheckpointMeta, type Drawn } from "./fxConversation";
import { loadCredentials, saveCredentials } from "./chatgpt";
import { loadSignIns, oauthOf } from "./oauth";
import { openAICredentials } from "./oauth/openai";
import { installGuides } from "./fxEnvironment";
import { chatMode, setChatMode, setTurnMode } from "./planMode";
import { modeCommand, modeNote, parsePlan, type PlanCardState } from "@/plan";
import { loadInstructions, syncInstructions } from "@/projectInstructions";
import type { DiagnosticsResult } from "@/diagnostics";
import { describePick, pickFileName, takePick } from "./selection";
import { cutTurn, dropTurn, prepareResume, turnRecorder, whenReady, type GiveUp } from "./reloadResume";
import { turnModeOf, type Resume } from "./resumeTurn";
import { showProjectInUrl, urlProject } from "@/projectUrl";

/** Small UI choices that survive a reload (localStorage). */
export const prefs = {
  get<T>(k: string, fallback: T): T {
    try { const v = localStorage.getItem(`factory.ui.${k}`); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem(`factory.ui.${k}`, JSON.stringify(v)); } catch {}
  },
};

export type Lane = "turbo" | "instant";
export type StepState = "pending" | "active" | "done" | "error";
export type BootStep = { id: "sw" | "kernel" | "build" | "turbo"; label: string; detail: string; state: StepState; ms?: number };
/** An image the user attached to a prompt: base64 bytes and a data URL to show. */
export type PromptImage = { data: string; mimeType: string; url: string; name?: string };
/** A text or code file the user attached (or a long paste): it goes to the model as text. */
export type PromptFile = { name: string; text: string };
export type ChatItem =
  | {
      kind: "user"; id: number; text: string; images?: PromptImage[]; files?: PromptFile[];
      /** In a shared session (src/collab): who asked, and whose AI ran it when it wasn't theirs. */
      by?: { name: string; color: string }; ai?: string;
    }
  | { kind: "agent"; id: number; text: string; /** A plan turn's reply that holds a plan: shown as the plan card. */ plan?: boolean; /** The card's edits and whether it was built. */ card?: PlanCardState }
  /** The model's reasoning before a reply or a step, timed from its first word to its last. */
  | { kind: "thought"; id: number; text: string; startedAt: number; endedAt?: number }
  | {
      kind: "tool"; id: number; callId: string; name: string; arg: string; state: "run" | "done" | "error"; detail?: string;
      /** The tool's input as the model sent it. */
      input?: Record<string, unknown>;
      /** A browser screenshot's thumbnail (a JPEG data URL). */
      image?: string;
      /** A sub-agent's steps (spawn_agent), as they happen. */
      steps?: { id: string; name: string; arg: string; state: "run" | "done" | "error" }[];
    }
  | { kind: "meta"; id: number; text: string; tone?: "error" | "muted"; cost?: Cost; /** The turn's commit, when it changed files (Restore to here). */ checkpoint?: string };

export type State = {
  phase: "booting" | "ready" | "error";
  error: string | null;
  steps: BootStep[];
  bootMs: number | null;
  linuxReady: boolean;
  turboReady: boolean;
  /** next dev's health once started (linux.ts watches it): "restarting" while it is brought back, "down" when it gave up. */
  previewHealth: linux.PreviewHealth;
  /** While next dev is being brought back (or waits to try again): what is being done, in a few words. */
  previewNote: string | null;
  /** The open project's files differ from the baked starter's (refreshed after boot and after writes). */
  projectTouched: boolean;
  /** projectTouched has been read from the guest at least once (until then it is a guess). */
  touchedKnown: boolean;
  /** Why Linux could not start, when it is one the user can act on: "disk-broken" (repairDisk/saveProjects/resetLinux) or "disk-in-use" (another tab has it). */
  bootProblem: "disk-broken" | "disk-in-use" | "disk-moved" | "sw-timeout" | null;
  /** What the boot is waiting on right now, while it waits (before any bootProblem): "service-worker" or "disk-lock" (another tab has Linux; at most 5 s, then bootProblem "disk-in-use"). */
  bootWaiting: "service-worker" | "disk-lock" | null;
  turboStartedAt: number | null;
  turboMs: number | null;
  lane: Lane;
  /** Oldest first. `sha` and `time` are set for versions kept in git (not the older saved ones). */
  versions: { n: number; label: string; sha?: string; time?: number }[];
  viewing: number | null;
  /** What the preview shows: "instant · 140 ms", "next dev --turbopack · 80 ms"... */
  location: string;
  route: string;
  /** The page the preview frame is on now, without the lane's prefix: follows its own links and history too. */
  framePath: string;
  buildError: string | null;
  frame: { loaded: boolean; blank: boolean };
  /** The preview showed the project from its saved files before Linux was up (src/early.ts). */
  early: boolean;
  busy: boolean;
  /** What the agent's cursor says it is doing. */
  activity: string;
  turnStartedAt: number | null;
  /** While a model request waits to be tried again: "The model is busy, trying again in 4 s". */
  turnNote: string | null;
  chat: ChatItem[];
  notice: string | null;
  /** /clear is waiting for the person to confirm the reset (ClearProjectDialog). */
  confirmClear: boolean;
  /** The agent's questions waiting for the person's answers (ask_user), or null. */
  question: { id: number; questions: import("@/agent").AskQuestion[] } | null;
  filesRev: number;
  settings: ModelSettings;
  /** The app projects on the guest's disk, newest first, and the open one. */
  projects: linux.Project[];
  projectId: string | null;
  /** Bumps when another project opens: the terminal and the editor start over. */
  projectRev: number;
  /** Whether the open project's conversation has been read back (the Chat shows a placeholder until then). */
  chatReady: boolean;
  /** Bumps when the Chat changed the shared conversation: the fx terminal reopens on it (fxSync.ts). */
  fxRev: number;
  /** A turn is running in the fx terminal: the Chat shows its steps as they come and waits to send. */
  fxTurn: boolean;
  /** Whether the no-CORS tunnel's relay answers (null: not checked yet). */
  relay: boolean | null;
};

const STEPS: BootStep[] = [
  { id: "sw", label: "Preview", detail: "", state: "pending" },
  { id: "kernel", label: "Linux", detail: "", state: "pending" },
  { id: "build", label: "Your app", detail: "", state: "pending" },
  { id: "turbo", label: "Next.js", detail: "", state: "pending" },
];

let state: State = {
  phase: "booting",
  error: null,
  steps: STEPS,
  bootMs: null,
  linuxReady: false,
  turboReady: false,
  previewHealth: "starting",
  previewNote: null,
  projectTouched: false,
  touchedKnown: false,
  bootProblem: null,
  bootWaiting: null,
  turboStartedAt: null,
  turboMs: null,
  lane: "instant", // until Turbopack's first compile is done
  versions: [],
  viewing: null,
  location: "",
  route: "/",
  framePath: "/",
  buildError: null,
  frame: { loaded: false, blank: true },
  early: false,
  busy: false,
  activity: "",
  turnStartedAt: null,
  turnNote: null,
  chat: [],
  notice: null,
  confirmClear: false,
  question: null,
  filesRev: 0,
  settings: loadSettings(),
  projects: [],
  projectId: null,
  projectRev: 0,
  fxRev: 0,
  fxTurn: false,
  chatReady: false,
  relay: null,
};

const listeners = new Set<() => void>();
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}
export const getState = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
/** Calls back on every change, outside React (the chat queue follows turns with it). */
export const onFactory = subscribe;
export function useFactory<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

const step = (id: BootStep["id"], patch: Partial<BootStep>) =>
  set((s) => ({ steps: s.steps.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const nextId = () => ++seq;

/** Resolves once Linux is up (the terminals wait on it). */
let linuxUp!: () => void;
export const linuxReady = new Promise<void>((r) => (linuxUp = r));

// --- the preview frame ----------------------------------------------------------------
let iframe: HTMLIFrameElement;
let pane: HTMLElement;

export function attachPreview(paneEl: HTMLElement, frameEl: HTMLIFrameElement) {
  if (iframe) return;
  pane = paneEl;
  iframe = frameEl;
  mountPilot(pane, iframe);
  // A frame left on the refused page, or not going through the Service Worker, reloads by itself.
  watchPreviewFrame({
    frame: iframe,
    health: () => state.previewHealth,
    // Not while next dev is stopped on purpose (a WordPress project, or the project went to another tab).
    onTurbo: () => state.linuxReady && state.lane === "turbo" && state.viewing === null && !linux.nextIsPaused(),
    blank: () => state.frame.blank && state.projectTouched && !state.busy,
    quietMs: previewQuietMs,
    answers: () => fetchApp("/preview", { method: "HEAD", signal: AbortSignal.timeout(30_000) }).then((r) => (void r.arrayBuffer().catch(() => {}), true), () => false),
    reload: () => show(undefined, true),
    log: (l) => console.info("[recover]", l),
  });
  iframe.addEventListener("load", () => {
    set({ frame: { loaded: true, blank: isBlank() }, framePath: currentRoute() });
    watchFrame();
  });
  // A React page renders after its load event, and the agent's writes change it: look again.
  setInterval(() => {
    if (!state.frame.loaded) return;
    const blank = isBlank();
    if (blank !== state.frame.blank) set({ frame: { loaded: true, blank } });
  }, 700);
}

/** Nothing a person would see: no text and no media. */
function isBlank(): boolean {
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
function currentRoute(): string {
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
    // The address field (App.tsx PreviewToolbar) follows the app's own navigation, not only loads.
    const sync = () => { const p = currentRoute(); if (p !== state.framePath) set({ framePath: p }); };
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

// --- app files: the live disk, or a saved version ---------------------------------------
// Versions are the project's git commits (src/ui/history.ts), one per turn; their files are read
// from git when one is viewed. Versions saved in IndexedDB before that (store.ts) still show,
// first, read-only; new ones are no longer written there. A disk without git keeps the old way.
type Version = { n: number; label: string; files: Map<string, string>; sha?: string; time?: number };
let versions: Version[] = [];
const viewingVersion = () => versions.find((v) => v.n === state.viewing) ?? null;

async function appFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const f of await listFiles()) {
    const text = await readFile(f);
    if (text !== null) files.set(f, text);
  }
  return files;
}

const liveSource: Source = {
  read: readFile,
  routeFiles: async () => (await listFiles()).filter((f) => f.startsWith("app/")),
};
const versionSource = (v: Version): Source => ({
  read: async (p) => v.files.get(p) ?? (p.startsWith("node_modules/") ? readFile(p) : null),
  routeFiles: async () => [...v.files.keys()].filter((f) => f.startsWith("app/")),
});

const publishVersions = () => set({ versions: versions.map((v) => ({ n: v.n, label: v.label, sha: v.sha, time: v.time })) });

/** The versions list: the saved ones from before git, then the project's commits, oldest first. */
let legacy: Version[] = [];
async function loadVersionList() {
  const saved = await loadVersions(state.projectId ?? "default");
  legacy = saved.map((v) => ({ n: v.n, label: v.label, files: new Map(Object.entries(v.files)) }));
  await refreshGitVersions();
}
async function refreshGitVersions() {
  const h = await import("./history");
  const list = await h.commits().catch(() => []);
  const known = new Map(versions.filter((v) => v.sha).map((v) => [v.sha!, v.files]));
  versions = [...legacy, ...list.reverse().map((c) => ({ n: 0, label: c.subject, sha: c.sha, time: c.time, files: known.get(c.sha) ?? new Map<string, string>() }))].map((v, i) => ({ ...v, n: i + 1 }));
  publishVersions();
}

/** On opening a project: its repository (git init on first open) and its versions. */
async function openHistory() {
  // The project's secrets in .env.local, at run time only (src/secrets.ts).
  void import("@/secrets").then((m) => m.openSecrets());
  // The project's database server, if it has one (src/db/guestDb.ts).
  void import("@/db/guestDb").then((m) => m.startIfUsed()).catch((e) => console.warn("[factory] database", e));
  void import("./checkpoints").then((m) => m.loadCheckpoints(state.projectId ?? "default"));
  const git = await (await import("./history")).openRepo();
  await loadVersionList();
  if (!git) await snapshot("starter app");
}

async function snapshot(label: string, reply = "") {
  const h = await import("./history");
  if (await h.hasRepo()) {
    const commit = await h.commitTurn(label, reply).catch((e) => { console.warn("[factory] could not commit the turn", e); return null; });
    await refreshGitVersions();
    return commit;
  }
  const files = await appFiles();
  const prev = versions.at(-1);
  if (prev && prev.files.size === files.size && [...files].every(([k, v]) => prev.files.get(k) === v)) return;
  versions.push({ n: versions.length + 1, label, files });
  publishVersions();
  void saveVersions(state.projectId ?? "default", versions.map((v) => ({ n: v.n, label: v.label, files: Object.fromEntries(v.files) })));
  return null;
}

/** The Versions view's "Save version": the hand edits since the last turn, as a version. */
export async function saveVersion(label: string) {
  const commit = await snapshot(label);
  if (commit) void (await import("./checkpoints")).checkpointTurn(state.projectId ?? "default", commit.sha, label);
  return commit;
}

/**
 * Puts the project's files back as they were at a version, as a new commit of its own: `ref` is
 * a commit, or the number of a version saved before git (its files are written back).
 */
export async function restoreVersion(ref: string | number, title?: string) {
  if (state.busy || restoring) throw new Error("Wait for the agent to finish.");
  const v = versions.find((x) => (typeof ref === "number" ? x.n === ref : x.sha === ref));
  if (!v) throw new Error("That version is gone.");
  title ??= (await import("./checkpoints")).versionTitleOf(ref);
  restoring = true;
  set({ viewing: null });
  try {
    const h = await import("./history");
    const label = `Restored ${title}`;
    const r = v.sha ? await h.restoreTo(v.sha, label) : await restoreFiles(v.files, title, label);
    await refreshGitVersions();
    // The same as a write: the saved copy follows (touchProject) and the preview rebuilds.
    if (r.changed.length) {
      changed();
      restoredNote = `(The user restored the app's files to "${title}"${v.sha ? ` (${v.sha.slice(0, 7)})` : ""}. Read a file again before editing it.)`;
    } else void show();
    if (r.commit) void (await import("./checkpoints")).checkpointTurn(state.projectId ?? "default", r.commit.sha, label);
    return r;
  } finally {
    restoring = false;
  }
}

/** A version saved before git, back on disk: its files written, the ones it lacked removed, then a commit. */
async function restoreFiles(files: Map<string, string>, title: string, label: string) {
  const h = await import("./history");
  const { withIgnores } = await import("@/gitHistory");
  // Work not yet committed is kept first, so this can be undone like any restore.
  await h.commitAs(`Before restoring ${title}`);
  const now = await listFiles();
  // .gitignore stays: without it node_modules would land in the history.
  const gone = now.filter((p) => !files.has(p) && p !== ".gitignore");
  if (gone.length) await exec(`rm -f -- ${gone.map((p) => `'${p.replace(/'/g, "'\\''")}'`).join(" ")}`, 30_000);
  const changed = [...gone];
  for (const [p, text] of files) {
    const want = p === ".gitignore" ? (withIgnores(text) ?? text) : text;
    if ((await readFile(p)) === want) continue;
    await writeFile(p, want);
    changed.push(p);
  }
  if (await h.hasRepo()) return { commit: await h.commitAs(label), changed };
  await snapshot(label);
  return { commit: null, changed };
}
let restoring = false;
/** Told to the agent with the next prompt after a restore from the History panel. */
let restoredNote = "";

/** After git put other files in place (a switch of direction, src/ui/directions.ts): the versions and the preview follow. */
export async function filesSwitched(count: number, note = "") {
  set({ viewing: null });
  await refreshGitVersions();
  if (count) changed(); else void show();
  if (note) restoredNote = note;
}

/** Views a saved version (null: the live files). The newest version is the live one. */
export async function viewVersion(n: number | null) {
  const live = n === null || n === versions.at(-1)?.n;
  if (!live) await versionFiles(n);
  set({ viewing: live ? null : n });
  void show();
}

/** A version's files (read from git the first time). */
export async function versionFiles(n: number): Promise<Map<string, string>> {
  const v = versions.find((x) => x.n === n);
  if (!v) return new Map();
  if (v.sha && !v.files.size) v.files = await (await import("./history")).filesAt(v.sha);
  return v.files;
}

/** The live disk's app files, for comparing a version saved before git with now. */
export const liveFiles = () => appFiles();

/** The files the Files tab shows: the version being viewed, or the live disk. */
export async function filesForView(): Promise<{ list: string[]; read: (p: string) => Promise<string | null> }> {
  const v = viewingVersion();
  if (v) return { list: [...v.files.keys()].sort(), read: async (p) => v.files.get(p) ?? null };
  if (!state.linuxReady) return { list: [], read: async () => null };
  return { list: await listFiles(), read: readFile };
}

// --- lanes and showing the app -------------------------------------------------------
export function setLane(next: Lane) {
  if (next === "turbo" && !state.turboReady) {
    set({ notice: "Turbopack is still starting." });
    return;
  }
  prefs.set("lane", next);
  set({ lane: next, notice: null });
  void show();
}

let build: BuildResult | undefined;
let buildVersion = 0;

function instantAnswer(path: string): Answer {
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
  const loaded = new Promise<void>((r) => iframe.addEventListener("load", () => r(), { once: true }));
  iframe.src = src;
  return Promise.race([loaded, sleep(120_000).then(() => {})]);
}

let touchedTimer: number | undefined;
/** Re-reads state.projectTouched (debounced; a `diff` against ~/.factory/starter in the guest). */
function refreshTouched() {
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

let chain = Promise.resolve();
/**
 * Shows the app: a saved version (instant), or the live files in the lane chosen. In the
 * Turbopack lane the open page hot-reloads over the guest WebSocket, so it is loaded again
 * only on a route change, a lane or version switch, or `force` (the user's rebuild).
 */
/** A route show() held back while next dev restarted: loaded when it is up. */
let heldRoute: string | null = null;
export function show(at?: string, force = false): Promise<void> {
  chain = chain.then(async () => {
    // A WordPress project shows in its own pane (src/wp/), not on next dev.
    if (!state.linuxReady || !iframe || linux.nextIsPaused()) return;
    const route = at ?? currentRoute();
    const tail = route === "/" ? "" : route;
    const v = viewingVersion();
    // The in-tab build only knows Next.js: another framework's project waits for its dev server.
    if ((v || state.lane === "instant") && linux.devKind() !== "next") return;
    if (v || state.lane === "instant") {
      const next = await buildInstant(v ? versionSource(v) : liveSource);
      if (next.ok && !v) void rememberPackages();
      // The early preview's page is this same build: keep it rather than reload it.
      const same = state.early && next.ok && build?.ok && next.js === build.js && next.css === build.css && route === currentRoute();
      build = next;
      if (same) return set({ route, location: `instant · ${next.ms} ms`, buildError: null });
      buildVersion++;
      prefs.set("route", route);
      set({
        route,
        location: build.ok ? `instant · ${build.ms} ms` : "instant · build failed",
        buildError: build.ok ? null : build.errors,
      });
      await load("/instant" + tail + "?v=" + buildVersion);
    } else {
      prefs.set("route", route);
      let onTurbo = false;
      try { onTurbo = (iframe.contentWindow?.location.pathname ?? "").startsWith("/preview"); } catch {}
      if (!force && onTurbo && route === currentRoute()) {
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
let adopting = false;
/**
 * Starts next dev (`start`, at boot: the preview as soon as it can be), or takes it on once it
 * listens (after a shell command: one connect). The preview then runs on it, and the watchdog
 * and snapshots start. startNext() adopts a server already listening (a restored snapshot).
 */
async function adoptNext(start = false) {
  if (adopting || state.turboReady || !state.linuxReady || linux.nextIsPaused()) return;
  adopting = true;
  try {
    if (!start && !(await linux.nextIsUp())) return;
    step("turbo", { state: "active" });
    set({ turboStartedAt: Date.now() });
    const ms = await startNext();
    step("turbo", { state: "done", ms });
    set({ turboReady: true, turboMs: ms, lane: "turbo" });
    // Even mid-turn: until now the preview shows the early build or nothing, and after this the
    // dev server's hot reload is what moves it (changed() doesn't load it again on this lane).
    if (state.viewing === null) await show();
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
function showEarly() {
  chain = chain.then(async () => {
    const id = state.projectId;
    if (!id || !iframe || state.linuxReady) return;
    // Only a Next.js app can be built early in the tab (a WordPress site or another framework can't).
    const { readList } = await import("@/projects");
    const kind = (await readList()).find((p) => p.id === id)?.kind;
    if (kind && kind !== "next") return;
    const src = await earlySource(id);
    if (!src || state.linuxReady) return;
    const b = await buildInstant(src);
    if (!b.ok || state.linuxReady) return;
    const route = prefs.get("route", "/");
    build = b;
    buildVersion++;
    set({ route, early: true, location: `instant · ${b.ms} ms` });
    await load("/instant" + (route === "/" ? "" : route) + "?v=" + buildVersion);
  }).catch((e) => console.warn("[factory] early preview", e));
}
let showTimer: number | undefined;
/** After a file write: the Instant lane rebuilds once the writes settle; Turbopack hot-reloads by itself. */
let touchTimer: number | undefined;
const changed = () => {
  set((s) => ({ filesRev: s.filesRev + 1 }));
   refreshTouched();
  linux.nudgePreview();
  clearTimeout(touchTimer);
  // The project's files are saved outside the disk (src/projects.ts) right after a write settles,
  // so another tab or a closed one never misses it.
  touchTimer = window.setTimeout(() => void linux.touchProject?.().then(refreshProjects).catch(() => {}), 300);
  if (state.lane === "turbo" && state.viewing === null) return;
  clearTimeout(showTimer);
  showTimer = window.setTimeout(() => void show(), 150);
};

/** The Files tab saved or removed a file: the same as an agent's write. */
export const fileChanged = () => changed();

/** Error lines from next dev's log, each with the code frame or stack after it. */
function errorBlocks(lines: string[]): string[] {
  const errors: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/error|⨯|failed|cannot|unexpected|not defined|module not found/i.test(lines[i]) || /^ (GET|POST) /.test(lines[i])) continue;
    const block = [lines[i]];
    while (block.length < 10 && i + 1 < lines.length && /^(\s|>|\||\d)/.test(lines[i + 1])) block.push(lines[++i]);
    const text = block.join("\n");
    if (!errors.includes(text)) errors.push(text);
  }
  return errors;
}

/** What check_preview tells the agent. */
export async function check(path?: string): Promise<string> {
  // A WordPress site runs on its own origin, in its own pane (src/wp/check.ts).
  if (linux.devKind() === "wordpress") return (await import("@/wp/check")).checkSite(path);
  if (state.viewing !== null) set({ viewing: null });
  const route = path ? (path.startsWith("/") ? path : "/" + path) : currentRoute();
  if (state.lane === "turbo") {
    const before = (await nextLog()).split("\n").length;
    const t0 = performance.now();
    let status = 0;
    try {
      const r = await fetchApp("/preview" + (route === "/" ? "" : route));
      status = r.status;
      await r.arrayBuffer();
    } catch {}
    const ms = Math.round(performance.now() - t0);
    await show(route); // loads only for another route: the open page hot-reloads
    await sleep(1500); // HMR, hydration, effects, and the dev overlay
    const errors = errorBlocks((await nextLog()).split("\n").slice(Math.max(0, before - 3)));
    let text = "", overlay = "";
    try {
      const doc = iframe.contentDocument;
      text = doc?.body?.innerText ?? "";
      const root = (doc?.querySelector("nextjs-portal") as HTMLElement | null)?.shadowRoot;
      // innerText of its elements, not textContent: the shadow root carries its stylesheet.
      overlay = root ? [...root.children].filter((c) => c.tagName !== "STYLE").map((c) => (c as HTMLElement).innerText ?? "").join("\n").trim() : "";
    } catch {}
    // An error page, or a page that renders nothing while next dev logs errors: show them.
    set({ buildError: errors.length && (status >= 500 || isBlank()) ? errors.slice(-3).join("\n\n") : null });
    const parts = [`${linux.devKind() === "next" ? "next dev --turbopack" : "The dev server"} answered ${status} for ${route} in ${ms} ms.`];
    if (errors.length) parts.push(`SERVER/BUILD ERRORS\n${errors.slice(-12).join("\n")}`);
    if (overlay) parts.push(`DEV OVERLAY\n${overlay.slice(0, 2000)}`);
    parts.push(runtimeErrors.length ? `RUNTIME ERRORS\n${[...new Set(runtimeErrors)].slice(0, 8).join("\n")}` : "No runtime errors in the browser.");
    parts.push(`Rendered text:\n${text.slice(0, 3000) || "(empty page)"}`);
    return parts.join("\n\n");
  }
  await show(route);
  await sleep(800);
  if (!build) return "not built yet";
  if (!build.ok) return `BUILD FAILED\n${build.errors}`;
  let text = "";
  try { text = iframe.contentDocument?.body?.innerText ?? ""; } catch {}
  const errors = runtimeErrors.length ? `RUNTIME ERRORS\n${[...new Set(runtimeErrors)].slice(0, 8).join("\n")}` : "No runtime errors.";
  return `Built in the tab in ${build.ms} ms (instant preview; Turbopack is still starting).\n\n${errors}\n\nRendered text (${route}):\n${text.slice(0, 3000) || "(empty page)"}`;
}

/** The diagnostics tool's checks (src/diagnostics.ts), on a freshly loaded preview. */
async function diagnose(): Promise<DiagnosticsResult> {
  const { runDiagnostics } = await import("@/diagnostics");
  return runDiagnostics({
    exec: (c, ms) => exec(c, ms),
    typecheck: async () => (await import("@/typecheck")).typecheckInPage(),
    nextLog: async () => (state.turboReady ? nextLog() : null),
    buildErrors: () => (state.lane === "instant" && build && !build.ok ? build.errors : null),
    runtimeErrors: async () => {
      if (state.viewing !== null) set({ viewing: null });
      await show(undefined, true);
      await sleep(1500); // hydration and effects
      return runtimeErrors.slice();
    },
  });
}

// --- settings --------------------------------------------------------------------------
export function updateSettings(next: ModelSettings) {
  saveSettings(next);
  agentPair = undefined; // the next turn starts an agent on the new provider
  set({ settings: next });
}

export function routeOf(s: ModelSettings): ModelRoute | null {
  const headers = { ...headerRecord(s), ...(s.preset === "anthropic" ? ANTHROPIC_BROWSER : {}) };
  if (s.preset === "chatgpt") {
    return {
      kind: "codex",
      async credentials() {
        const c = await loadCredentials();
        if (!c) throw new Error("Sign in with ChatGPT in Settings first.");
        return c;
      },
      onCredentials: saveCredentials,
    };
  }
  // OpenAI's account token uses Responses, not the Chat Completions route below.
  if (s.preset === "oauth-openai") return { kind: "openai-responses", credentials: openAICredentials };
  // Sign in with Vercel: AI Gateway, as fx login uses it, with the login's token for a key (AI Gateway allows CORS: no tunnel).
  if (s.preset === "oauth-vercel") {
    const v = oauthOf("oauth-vercel")!;
    return { kind: "gateway", token: () => v.token(), headers, forceRelay: viaRelay(s) };
  }
  // Every signed-in or keyed source uses the same saved transport choice (modelNetwork.ts).
  const signIn = oauthOf(s.preset);
  if (signIn) {
    return { kind: "openai", name: signIn.id, baseUrl: signIn.baseUrl, token: () => signIn.token(), headers: { ...signIn.headers(), ...headers }, tunnel: true, forceRelay: viaRelay(s) };
  }
  const tunnel = viaTunnel(s), forceRelay = viaRelay(s);
  if (s.preset === "gateway") return s.apiKey.trim() ? { kind: "gateway", apiKey: s.apiKey.trim(), headers, tunnel, forceRelay } : null;
  // libfx reserves the provider names gateway, google, codex and grok.
  const name = s.preset === "google" ? "gemini" : s.preset;
  return { kind: "openai", name, baseUrl: repairBaseUrl(s.baseUrl), apiKey: s.apiKey, headers, tunnel, forceRelay };
}

// --- chat ------------------------------------------------------------------------------
let agentPair: AgentPair | undefined;
/** The Chat conversation after its last turn: a new agent (a reload, another model source) continues it. */
let savedCheckpoint: Uint8Array | undefined;
/** The conversation before its last turn: retry and edit-and-resend start the last turn again from here. */
let beforeCheckpoint: Uint8Array | undefined;
/** Browser screenshots' thumbnails, waiting for their tool_end. */
const shotThumbs: string[] = [];
let agentFull = false;
let agentGuides = "";
let agentServers = "";
let controller: AbortController | undefined;
/** A turn a reload cut short, about to carry on (resumeAfterReload), and the cancel of its wait. */
let pendingResume: Resume | null = null;
let cancelResume: (() => void) | null = null;

const push = (item: ChatItem) => set((s) => ({ chat: [...s.chat, item] }));
const patchItem = (id: number, patch: Partial<ChatItem>) =>
  set((s) => ({ chat: s.chat.map((c) => (c.id === id ? ({ ...c, ...patch } as ChatItem) : c)) }));

/** v0id-browser's tools (src/mcp/browserServer.ts) that act on the panel with the cursor. */
const BROWSER_TOOLS = new Set(["get_window_state", "click", "type_text", "set_value", "press_key", "scroll", "move_cursor", "navigate"]);

/** A browser tool call in a few words, for the transcript. */
function browserArg(name: string, i: Record<string, unknown>): string {
  const at = i.element_index !== undefined ? `[${String(i.element_index)}]` : i.element_token ? String(i.element_token) : i.x !== undefined ? `${String(i.x)},${String(i.y)}` : "";
  const extra = name === "type_text" ? `"${String(i.text ?? "").slice(0, 40)}"` : name === "press_key" ? [...((i.modifiers as string[]) ?? []), i.key].join("+")
    : name === "set_value" ? `= "${String(i.value ?? "").slice(0, 40)}"` : name === "scroll" ? String(i.direction ?? "") : name === "navigate" ? String(i.path ?? "/")
    : name === "get_window_state" && i.query ? `"${String(i.query)}"` : "";
  return [at, extra].filter(Boolean).join(" ");
}

/** Opens a route in the panel and returns its text: v0id-browser's navigate. */
async function navigate(path: string): Promise<string> {
  if (linux.devKind() === "wordpress") return (await import("@/wp/check")).openPage(path);
  if (state.viewing !== null) set({ viewing: null });
  await show(path || "/", true);
  // The page as it paints, not as it starts loading (src/pilot.ts settle).
  await sleep(150);
  await import("@/pilot").then((m) => m.settle()).catch(() => {});
  let t = "";
  try { t = iframe.contentDocument?.body?.innerText ?? ""; } catch {}
  return `Opened ${path || "/"}. Page text:\n${t.slice(0, 800)}`;
}

/** A v0id-browser client for scripts/ and the console (its own server, the same pilot). */
let pageMcp: Promise<BrowserMcp> | undefined;
const browserMcp = () => (pageMcp ??= import("@/mcp/browserServer").then((m) => m.connectBrowserMcp({ navigate, checkPreview: check }, "v0id-console")));

/** What the cursor's badge says for a tool. */
function doing(name: string, input: Record<string, unknown>): string | null {
  const s = (k: string) => String(input[k] ?? "");
  switch (name) {
    case "write_file": return `writing ${s("path")}`;
    case "edit_file": return `editing ${s("path")}`;
    case "read_file": return `reading ${s("path")}`;
    case "list_files": return "looking at the files";
    case "check_preview": return `checking ${s("path") || "the page"}`;
    case "diagnostics": return "checking for problems";
    case "design_review": return "reviewing the design";
    case "audit_page": return "auditing the page";
    case "security_check": return "checking security";
    case "db_schema": case "db_query": case "migrate": return "working on the database";
    case "generate_image": return "making an image";
    case "diff_since": return "looking at what changed";
    case "restore": return `going back to ${s("ref")}`;
    case "directions": return s("action") === "start" ? "trying another way" : s("action") === "switch" ? `switching to ${s("name")}` : "looking at the directions";
    case "run": return `$ ${s("command").slice(0, 40)}`;
    case "spawn_agent": return `sub-agent: ${s("description").slice(0, 48)}`;
    case "ask_user": return "waiting for your answer";
    default: return null;
  }
}

/** libfx's supportsJspi, without loading libfx for it. */
const jspi = () => {
  const wasm = WebAssembly as typeof WebAssembly & { Suspending?: unknown; promising?: unknown };
  return typeof wasm.Suspending === "function" && typeof wasm.promising === "function";
};
/** The agent's code, loaded on the first turn (or when the page is idle after boot). */
const agentModule = () => import("@/agent");

/** Why a turn can't start now, or null. */
function cannotSend(): string | null {
  const s = state.settings;
  const blocking = problems(s).find((p) => p.level === "error");
  if (!routeOf(s)) return "Paste an AI Gateway key in Settings first.";
  if (blocking) return blocking.text;
  if (!jspi()) return "This browser lacks WebAssembly JSPI; use a recent Chrome.";
  if (!state.linuxReady) return "Linux is still booting; one moment.";
  if (state.fxTurn) return "fx is working on a turn. Send once it's done, or stop it in fx.";
  return null;
}

/** A small JPEG of a screenshot for the transcript (the model gets the full one). */
async function thumbnail(data: string, mimeType: string, width = 560): Promise<string | undefined> {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: mimeType }));
    const scale = Math.min(1, width / bmp.width);
    const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
    return await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(blob); });
  } catch {
    return undefined;
  }
}

/** The plan card's steps as edited, and whether it was built: kept with its reply in the transcript. */
export function savePlanCard(id: number, card: PlanCardState) {
  patchItem(id, { card });
  void kv.set(chatKey("items"), state.chat).catch(() => {});
}

/** A plan turn's last reply that parses as a plan becomes the plan card. */
function markPlan(since: number) {
  const reply = state.chat.slice(since).findLast((c) => c.kind === "agent");
  if (reply?.kind === "agent" && parsePlan(reply.text)) patchItem(reply.id, { plan: true });
}

/** Starts a Chat turn, with images if the user attached some. Returns why it can't, or null. */
export async function send(text: string, images: PromptImage[] = [], files: PromptFile[] = [], from?: { by: { name: string; color: string }; ai?: string }): Promise<string | null> {
  // A turn a reload cut short, carrying on (resumeAfterReload): its message is shown already.
  const resume = pendingResume;
  pendingResume = null;
  // A question is open: what they type is the answer (to the first question; the card takes several).
  if (!resume && asking && state.question && text.trim()) { void answerQuestion(state.question.questions.map((_, i) => (i === 0 ? text.trim() : ""))); return null; }
  text = text.trim();
  // "/plan <ask>" and "/ask <ask>" switch to that mode and ask.
  const command = resume ? null : modeCommand(text);
  if (command) { setChatMode(command.mode); text = command.ask; }
  if (!resume && ((!text && !images.length && !files.length) || state.busy)) return null;
  const why = cannotSend();
  if (why) return why;
  const s = state.settings;
  const route = routeOf(s)!;
  // Visual edit: the element picked in the preview goes with the message, as text and a crop.
  const picked = resume ? null : takePick();
  if (picked) {
    files = [...files, { name: pickFileName(picked), text: describePick(picked) }];
    if (picked.image) images = [...images, picked.image];
  }
  if (!resume) {
    beforeCheckpoint = savedCheckpoint;
    push({ kind: "user", id: nextId(), text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...from });
    // Kept at once: a reload mid-turn still shows what was asked.
    void kv.set(chatKey("items"), state.chat).catch(() => {});
  }
  // Plan and Ask: the turn looks and answers, with a plan or in words (src/plan.ts); its tools
  // can't change anything. Kept with the turn's journal, so one carried on after a reload stays read-only.
  const mode = resume ? turnModeOf(resume.journal) : chatMode();
  const planning = mode === "plan";
  // The turn's steps as they happen, so a reload can carry it on (src/ui/reloadResume.ts).
  const rec = turnRecorder(state.projectId ?? "default", () => kv.set(chatKey("items"), state.chat), resume?.journal, resume ? () => set({ turnNote: null }) : undefined, mode);
  set({ busy: true, activity: "thinking", turnStartedAt: Date.now() });
  // The agent cursor appears only for actions on the page (pilot.ts); thinking and file
  // work show in the activity line instead.
  if (state.viewing !== null) { set({ viewing: null }); void show(); }

  let reply: number | null = null;
  let thought: number | null = null;
  const endThought = () => {
    if (thought !== null) patchItem(thought, { endedAt: Date.now() });
    thought = null;
  };
  /** Whether the agent wrote a file this turn (the fix-it pass checks only then). */
  let wrote = false;
  const tools = new Map<string, number>();
  const ui: AgentUi = rec.wrap({
    reasoning(delta) {
      reply = null;
      if (thought === null) {
        thought = nextId();
        push({ kind: "thought", id: thought, text: delta, startedAt: Date.now() });
      } else {
        const id = thought;
        set((st) => ({ chat: st.chat.map((c) => (c.id === id && c.kind === "thought" ? { ...c, text: c.text + delta } : c)) }));
      }
    },
    text(delta) {
      endThought();
      if (reply === null) {
        reply = nextId();
        push({ kind: "agent", id: reply, text: delta });
      } else {
        const id = reply;
        // A plan shows as its card while it streams, once its first step is in.
        const card = (c: { plan?: boolean }, text: string) => planning && !c.plan && /\[[ xX]\]/.test(text) && !!parsePlan(text);
        set((st) => ({ chat: st.chat.map((c) => (c.id === id && c.kind === "agent" ? { ...c, text: c.text + delta, ...(card(c, c.text + delta) ? { plan: true } : {}) } : c)) }));
      }
    },
    toolStart(callId, name, input) {
      reply = null;
      endThought();
      const i = (input ?? {}) as Record<string, unknown>;
      const d = doing(name, i);
      if (d) {
        set({ activity: d });
      } else if (BROWSER_TOOLS.has(name)) {
        set({ activity: name === "get_window_state" ? "looking at the page" : name.replace(/_/g, " ") });
      }
      const arg = BROWSER_TOOLS.has(name) ? browserArg(name, i) : String(i.path ?? i.command ?? "");
      const id = nextId();
      tools.set(callId, id);
      // write_file's content can be long: the transcript keeps a bounded copy of the input.
      const kept = Object.fromEntries(Object.entries(i).map(([k, v]) => [k, typeof v === "string" && v.length > 6000 ? v.slice(0, 6000) + "\n…" : v]));
      push({ kind: "tool", id, callId, name, arg, state: "run", input: kept });
    },
    toolEnd(callId, name, isError, content) {
      const id = tools.get(callId);
      const image = name === "get_window_state" ? shotThumbs.shift() : undefined;
      if (id) patchItem(id, { state: isError ? "error" : "done", detail: content?.slice(0, 4000), ...(image ? { image } : {}) });
      // next dev may have come up meanwhile (restart-next after a crash): take it on.
      if (name === "run" && !state.turboReady) void adoptNext();
    },
    changed() { wrote = true; changed(); },
    check,
    navigate,
    ask: askUser,
    diagnose: () => diagnose().then(async (d) => (await import("@/diagnostics")).formatDiagnostics(d)),
    captureViews: async () => (await import("./views")).captureViews(),
    audit: async () => (await import("./audit")).auditPage(),
    subagent(callId, step) {
      const id = tools.get(callId);
      if (!id) return;
      set((st) => ({
        chat: st.chat.map((c) => {
          if (c.id !== id || c.kind !== "tool") return c;
          const steps = [...(c.steps ?? [])];
          const at = steps.findIndex((x) => x.id === step.id);
          if (at >= 0) steps[at] = { ...steps[at], state: step.state };
          else steps.push(step);
          return { ...c, steps: steps.slice(-60) };
        }),
      }));
    },
    async screenshot(img) {
      const thumb = await thumbnail(img.data, img.mimeType);
      if (thumb) shotThumbs.push(thumb);
    },
  });

  // The prompt says what the panel runs: all of Next.js once Turbopack is up.
  if (agentPair && agentFull !== state.turboReady) agentPair = undefined;
  agentFull = state.turboReady;
  // Settings → Agent changed the guides that are on, the prompt, the tools or the MCP servers, or a backend was connected: a new agent gets them (and the conversation).
  // The project's kind picks the prompt and the guides (src/targets.ts): another kind, another agent.
  // Before Linux has opened the project, its kind is in the saved list.
  const kind = state.linuxReady ? linux.devKind() : ((await import("@/projects").then((m) => m.readList()).catch(() => [])).find((p) => p.id === state.projectId)?.kind ?? "next");
  // Its docs servers are connected by default, before the servers' signature below (src/mcp/kindConnections.ts).
  await import("@/mcp/kindConnections").then((m) => m.connectKindDefaults(kind)).catch(() => {});
  // search_docs looks in this kind's docs (src/mcp/docsSearch.ts).
  void import("@/mcp/docsSearch").then((m) => m.setDocsKind(kind));
  const guides = `${kind}\0${await guidesPrompt(kind)}\0${await agentConfigKey()}\0${await loadInstructions(state.projectId ?? "default")}\0${await import("@/backend/connect").then((m) => m.backendPrompt()).catch(() => "")}`;
  const servers = `${await import("@/mcp/userServers").then((m) => m.serversSignature()).catch(() => "")}\0${await import("@/ext/agentTools").then((m) => m.extensionsSignature()).catch(() => "")}`;
  if (agentPair && (agentGuides !== guides || agentServers !== servers)) dropAgent();
  // search_docs looks in this kind's docs (src/mcp/docsSearch.ts).
  void import("@/mcp/docsSearch").then((m) => m.setDocsKind(kind));
  agentGuides = guides;
  agentServers = servers;
  const { makeAgent, runTurn } = await agentModule();
  // A turn carrying on after a reload starts from the conversation with its steps so far in it.
  if (resume) dropAgent();
  agentPair ??= await makeAgent(route, s.model.trim(), ui, state.turboReady, resume ? resume.checkpoint : savedCheckpoint, kind);
  // This turn's agent, even if agentPair is reset meanwhile (the relay check, a settings change).
  let pair = agentPair;
  controller = new AbortController();
  shotThumbs.length = 0;
  newTurn();
  // The status line: a small model says now and then what the turn is doing (src/ui/turnStatus.ts).
  const asked = state.chat.findLastIndex((c) => c.kind === "user");
  const stopStatus = await import("./turnStatus").then((m) => m.watchTurn(route, s, () => state.chat.slice(Math.max(0, asked)))).catch(() => () => {});
  const t0 = performance.now();
  // "/<command> <arguments>" for an installed package's prompt: the agent gets the prompt itself (src/ext/prompts.ts).
  const packagePrompt = !resume && text.startsWith("/") ? await import("@/ext/prompts").then((m) => m.expandPromptCommand(text)).catch(() => null) : null;
  // Attached files go along as text, each in its own fenced block.
  const withFiles = [resume ? "" : restoredNote, resume ? "" : modeNote(mode), packagePrompt ?? text, ...files.map((f) => `${f.name}:\n\`\`\`\n${f.text}\n\`\`\``)].filter(Boolean).join("\n\n");
  if (!resume) restoredNote = "";
  const prompt = resume ? resume.prompt : images.length
    ? [...(withFiles ? [{ type: "text" as const, text: withFiles }] : []), ...images.map((im) => ({ type: "image" as const, data: im.data, mimeType: im.mimeType }))]
    : withFiles;
  const done = (r: Awaited<ReturnType<typeof runTurn>>, since: number) => {
    endThought();
    const secs = ((performance.now() - since) / 1000).toFixed(1);
    const cost = costOf(r.usage, s.model, s.preset) ?? undefined;
    const usage = cost ? ` · ${formatUsd(cost)}` : "";
    const err = r.error ? JSON.stringify(r.error) : "";
    push({ kind: "meta", id: nextId(), text: `${r.stopReason === "end_turn" ? "Done" : r.stopReason} in ${secs} s · ${modelLabel(s.model)}${usage}`, tone: "muted", ...(cost ? { cost } : {}) });
    const trouble = takeModelTrouble();
    if (trouble || err) push({ kind: "meta", id: nextId(), text: trouble ? troubleText(trouble, s) : explain(err, s), tone: "error" });
  };
  const since = state.chat.length;
  try {
    setTurnMode(mode);
    let r = await runTurn(pair.session(), rec.turn(prompt), ui, controller.signal);
    // libfx refused the saved conversation before doing anything: carry on from its finished
    // turns, then from none, rather than fail every turn from now on (src/ui/journalRepair.ts).
    if (r.error && state.chat.length === since) {
      const repair = await import("./journalRepair");
      if (repair.isJournalError(r.error)) {
        for (const cp of await repair.fallbacks(resume ? resume.checkpoint : savedCheckpoint, metaNow())) {
          console.warn("[factory] the saved conversation was refused; starting from", cp ? "its finished turns" : "a fresh one");
          dropAgent();
          savedCheckpoint = cp;
          agentPair = pair = await makeAgent(route, s.model.trim(), ui, state.turboReady, cp, kind);
          r = await runTurn(pair.session(), rec.turn(prompt), ui, controller.signal);
          if (!r.error || !repair.isJournalError(r.error) || state.chat.length !== since) break;
        }
      }
    }
    setTurnMode("build");
    done(r, t0);
    if (planning) markPlan(since);
    // The fix-it pass: a turn that wrote files is checked once, and its errors go back to the
    // agent for a bounded follow-up (FIX_ROUNDS), never in an open loop.
    const { FIX_ROUNDS, errorsOf, fixPrompt } = await import("@/diagnostics");
    for (let round = 0; round < FIX_ROUNDS && wrote && r.stopReason === "end_turn" && !controller.signal.aborted; round++) {
      wrote = false;
      set({ activity: "checking for problems" });
      const d = await diagnose().catch(() => null);
      const errors = d ? errorsOf(d).length : 0;
      if (!d || !errors || controller.signal.aborted) break;
      push({ kind: "meta", id: nextId(), text: `Found ${errors} problem${errors === 1 ? "" : "s"}. Fixing ${errors === 1 ? "it" : "them"}.`, tone: "muted" });
      const t1 = performance.now();
      r = await runTurn(pair.session(), rec.turn(fixPrompt(d)), ui, controller.signal);
      done(r, t1);
    }
  } catch (err) {
    const trouble = takeModelTrouble();
    push({ kind: "meta", id: nextId(), text: trouble ? troubleText(trouble, s) : explain(err instanceof Error ? err.message : String(err), s), tone: "error" });
  } finally {
    endThought();
    stopStatus();
    setTurnMode("build");
    set({ turnNote: null });
    try {
      // Kept in fx's session, the project's conversation (toTerminal below).
      savedCheckpoint = await pair.session().checkpoint();
    } catch (e) {
      console.warn("[factory] could not save the chat session", e);
    }
    await rec.end();
    await toTerminal();

    // The transcript as it renders, with no tool still spinning.
    void kv.set(chatKey("items"), state.chat.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" } : c)));
    set({ busy: false, activity: "", turnStartedAt: null });
    rest();
    await show();
    const commit = await snapshot(text, lastReply());
    set((st) => ({ filesRev: st.filesRev + 1 }));
    // A turn that changed files is a checkpoint in the History panel, and its last line in the chat can go back to it.
    if (commit) {
      const turn = state.chat.slice(state.chat.findLastIndex((c) => c.kind === "user") + 1).reverse();
      const meta = turn.find((c) => c.kind === "meta" && c.tone !== "error") ?? turn.find((c) => c.kind === "meta");
      if (meta && meta.kind === "meta") { patchItem(meta.id, { checkpoint: commit.sha }); void kv.set(chatKey("items"), state.chat).catch(() => {}); }
      void (await import("./checkpoints")).checkpointTurn(state.projectId ?? "default", commit.sha, text);
    }
  }
  return null;
}

/** The agent's last words in the newest turn (its summary), for the turn's commit. */
function lastReply(): string {
  for (let i = state.chat.length - 1; i >= 0; i--) {
    const c = state.chat[i];
    if (c.kind === "user") return "";
    if (c.kind === "agent" && c.text.trim()) return c.text;
  }
  return "";
}

// A model request waiting to be tried again says so in the turn's status line.
onModelRetry((w) => set({ turnNote: w ? retryNote(w) : null }));

/** A refused sign-in or key, or a provider that kept failing, as one line with what to do. */
function troubleText(t: ModelTrouble, s: ModelSettings): string {
  let name = presetOf(s.preset).label;
  if (presetOf(s.preset).group === "selfhosted") try { name = new URL(s.baseUrl).host; } catch {}
  if (t.kind === "auth") {
    return s.preset === "chatgpt" || oauthOf(s.preset)
      ? `Your ${name} sign-in has expired. Sign in again in Settings.`
      : `${name} rejected the API key (HTTP ${t.status}). Check it in Settings.`;
  }
  if (t.kind === "hop") return t.detail;
  if (t.kind === "refused") {
    const via = t.via === "relay" ? " through Noveo Relay" : t.via === "extension" ? " through Noveo Network" : "";
    return `${name} refused the request${via} (HTTP ${t.status})${t.detail ? `: “${t.detail.replace(/[.\s]+$/, "")}.”` : "."}`;
  }
  // The provider's own message says which kind of 429 it is (a usage limit, or a refusal).
  if (t.detail) return `${name} answered${t.status ? ` HTTP ${t.status}` : ""}: “${t.detail.replace(/[.\s]+$/, "")}.” Retry in a minute, or pick another model.`;
  return `${name} is unavailable right now${t.status ? ` (HTTP ${t.status})` : ""}. Retry in a minute, or pick another model.`;
}

/** A turn's error as one line, with what to do about it. */
function explain(err: string, s: ModelSettings): string {
  const blocked = err.match(/[\w.-]+(?::\d+)? doesn't allow requests from a browser tab\./);
  if (blocked) return `${blocked[0]} Pick another model source in Settings.`;
  if (err.includes("HostStreamFailed") || /Failed to fetch|NetworkError/i.test(err)) {
    if (s.preset === "gateway") return "The model request failed. Check the AI Gateway key in Settings.";
    let host = s.baseUrl;
    try { host = new URL(s.baseUrl).host; } catch {}
    return `Couldn't reach ${host}.`;
  }
  let msg: unknown = err;
  try { const j = JSON.parse(err); msg = j?.message ?? j?.error?.message ?? err; } catch {}
  return String(msg).split("\n")[0].slice(0, 300);
}

export const stop = () => { cancelResume?.(); controller?.abort(); };

/** Lets go of the current agent (its MCP connection too); the next turn makes a new one. */
function dropAgent() {
  const pair = agentPair;
  agentPair = undefined;
  void Promise.resolve(pair?.close?.()).catch(() => {});
}

/** A new conversation in this project: the agent forgets the old one; the app's files stay. */
export async function newChat() {
  stop();
  dropAgent();
  savedCheckpoint = beforeCheckpoint = undefined;
  set({ chat: [] });
  await Promise.all([kv.del(chatKey("items")), kv.del(chatKey("drawn"))]).catch(() => {});
  await toTerminal();
}

// --- /new and /clear, in the Chat or the fx terminal ---------------------------------------

/** /new: a new project from the starter app, opened, with a conversation of its own. */
export async function newProjectCommand() {
  await newProject(projectName(state.projects.map((p) => p.name)));
}

/** /clear asks first: ClearProjectDialog shows while this is set. */
export const requestClear = () => set({ confirmClear: true });
export const cancelClear = () => set({ confirmClear: false });

/**
 * /clear, confirmed: this project's files back to the starter app's and a new conversation. The
 * files as they were are kept first as a version ("Before /clear"), so the reset can be undone
 * from the versions; a project's own git history stays (linux.resetDisk keeps .git).
 */
export async function resetProject() {
  set({ confirmClear: false });
  stop();
  await snapshot("Before /clear");
  await linux.resetDisk();
  await linux.touchProject?.().catch(() => {});
  await newChat();
  await snapshot("Reset to the starter (/clear)");
  set((s) => ({ viewing: null, projectRev: s.projectRev + 1, filesRev: s.filesRev + 1, buildError: null }));
   refreshTouched();
  await show("/", true);
}

// --- /btw --------------------------------------------------------------------------------

/**
 * /btw: a side question about the conversation, answered with no tools by a model call of its
 * own. It can run while a turn does, and nothing of it joins the conversation or the terminal.
 */
export async function askBtw(question: string, onText: (text: string) => void, signal?: AbortSignal): Promise<string> {
  const why = cannotSend();
  if (why) throw new Error(why);
  const s = state.settings;
  const working = state.busy ? [...state.chat].reverse().find((c) => c.kind === "user") : undefined;
  const q = working && working.kind === "user" ? `(The agent is working on this right now: "${working.text.slice(0, 500)}")\n\n${question}` : question;
  const { askAside } = await agentModule();
  return askAside(routeOf(s)!, s.model.trim(), savedCheckpoint, q, onText, signal);
}

// --- the fx terminal, the same conversation (fxSync.ts) -----------------------------------

/** What the Chat's transcript shows of fx's conversation, and where its last turn started (retry). */
type ChatDrawn = Drawn & { before?: number; meta?: CheckpointMeta };
/** The Chat agent's checkpoint meta, kept for the checkpoints made from fx's history. */
let cpMeta: CheckpointMeta | undefined;
const metaNow = (): CheckpointMeta => cpMeta ?? { libfxVersion: "2", toolSchemaHash: "", model: state.settings.model };

const saveDrawn = (history: FxHistory) =>
  kv.set(chatKey("drawn"), { ...drawnOf(history), before: readCheckpoint(beforeCheckpoint)?.history.length ?? 0, meta: cpMeta } satisfies ChatDrawn);

/** A Chat turn (or a new chat) goes into fx's session, the project's conversation; the terminal reopens on it. */
async function toTerminal() {
  try {
    const cp = readCheckpoint(savedCheckpoint);
    cpMeta = cp?.meta ?? cpMeta;
    const history = cp?.history ?? [];
    await writeConversation(state.projectId ?? "default", history, state.settings.model);
    await saveDrawn(history);
  } catch (e) {
    console.warn("[factory] could not keep the conversation in fx's session", e);
  }
  set((s) => ({ fxRev: s.fxRev + 1 }));
}

/** The Chat before an fx turn's steps were shown in it (terminalStep), or null when none show. */
let chatBeforeFx: ChatItem[] | null = null;
/** The running fx turn's items' ids, by slot, so it redraws in place as it grows. */
const fxIds = new Map<string, number>();
const fxId = (key: string) => { let id = fxIds.get(key); if (id === undefined) fxIds.set(key, (id = nextId())); return id; };
/** An fx session record, as far as the Chat reads it. */
type FxRecord = Record<string, unknown> & { preferences?: { model?: unknown } };
const fxModel = (json: FxRecord | null) => (json?.preferences?.model as string | undefined) || state.settings.model.trim() || undefined;

/**
 * fx saved a step of a turn still running: the Chat shows the turn so far, with its status
 * line, as the fx tab shows a Chat turn (FxMirror), and holds its own sends until the turn
 * ends (cannotSend). Nothing is saved here; fromTerminal keeps the turn once it is done.
 */
export function terminalStep(project: string, bytes: Uint8Array) {
  if (project !== (state.projectId ?? "default") || state.busy) return;
  let json: FxRecord | null = null;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { return; }
  const history: FxHistory = Array.isArray(json?.history) ? json.history : [];
  const last = history.at(-1);
  if (!last || last.execution?.turn_summary?.completed_at_ms) return;
  const mine = readCheckpoint(savedCheckpoint)?.history ?? [];
  const prior = history.slice(0, -1);
  const continues = prior.length === mine.length && mine.every((t, i) => sameTurn(t, prior[i]));
  if (!chatBeforeFx) fxIds.clear();
  chatBeforeFx ??= state.chat;
  const opts = { preset: state.settings.preset, model: fxModel(json) };
  const base = continues ? chatBeforeFx : fxItems(prior, { ...opts, id: (k) => fxId(`p${k}`) });
  set({
    fxTurn: true,
    activity: runningActivity(last),
    turnStartedAt: state.turnStartedAt ?? Date.now(),
    chat: [...base, ...fxItems([last], { ...opts, id: fxId, open: true })],
  });
}

/** fx restarted or exited without finishing its turn: the Chat goes back to what it had. */
export function terminalIdle() {
  if (!state.fxTurn && !chatBeforeFx) return;
  const base = chatBeforeFx ?? state.chat;
  chatBeforeFx = null;
  fxIds.clear();
  set({ fxTurn: false, chat: base, ...(state.busy ? {} : { activity: "", turnStartedAt: null }) });
}

/**
 * A turn finished in the fx terminal: fx's session is the conversation, so the Chat's agent
 * continues from it and the transcript draws the turn (in place of its live steps).
 */
export async function fromTerminal(project: string, bytes: Uint8Array) {
  if (project !== (state.projectId ?? "default") || state.busy) return;
  const history = finishedHistory(bytes);
  if (!history?.length) return;
  let json: FxRecord | null = null;
  try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch {}
  const mine = readCheckpoint(savedCheckpoint)?.history ?? [];
  // The Chat as it was before the turn's steps showed (terminalStep), to add the turn to.
  const base = chatBeforeFx ?? state.chat;
  const live = chatBeforeFx !== null;
  chatBeforeFx = null;
  if (state.fxTurn) set({ fxTurn: false, activity: "", turnStartedAt: null });
  if (history.length === mine.length && sameTurn(history.at(-1), mine.at(-1))) { fxIds.clear(); if (live) set({ chat: base }); return; } // in step already
  // The terminal went on from this conversation, or started another one (/resume).
  const continues = mine.length < history.length && mine.every((t, i) => sameTurn(t, history[i]));
  savedCheckpoint = await checkpointOf(history, metaNow());
  beforeCheckpoint = await checkpointOf(history.slice(0, -1), metaNow());
  dropAgent();
  const added = continues ? history.slice(mine.length) : history;
  // One new turn keeps the ids its live steps had, so it doesn't redraw.
  const id = added.length === 1 && live ? fxId : () => nextId();
  const items = fxItems(added, { id, preset: state.settings.preset, model: fxModel(json) });
  fxIds.clear();
  set({ chat: continues ? [...base, ...items] : items });
  await Promise.all([saveDrawn(history), kv.set(chatKey("items"), state.chat)]).catch(() => {});
}

/**
 * Runs the last turn again from the conversation as it was before it: retry (the same
 * prompt) or edit-and-resend (`text` and `images` replace it). The app's files stay as the
 * last turn left them. Returns why it can't, or null.
 */
export async function redoLast(text?: string, images?: PromptImage[], files?: PromptFile[]): Promise<string | null> {
  if (state.busy) return null;
  const at = state.chat.findLastIndex((c) => c.kind === "user");
  if (at < 0) return null;
  const why = cannotSend();
  if (why) return why;
  const last = state.chat[at] as Extract<ChatItem, { kind: "user" }>;
  savedCheckpoint = beforeCheckpoint;
  dropAgent();
  set((s) => ({ chat: s.chat.slice(0, at) }));
  return send(text ?? last.text, images ?? last.images ?? [], files ?? last.files ?? []);
}
export const clearNotice = () => set({ notice: null });

// --- the agent's questions (ask_user) ---------------------------------------------------
let asking: { id: number; resolve: (answers: string[]) => void; reject: (e: Error) => void } | null = null;
/** Shows the agent's questions in the chat and resolves with the person's answers. */
function askUser(questions: import("@/agent").AskQuestion[], signal?: AbortSignal): Promise<string[]> {
  asking?.reject(new DOMException("Replaced by newer questions", "AbortError"));
  const id = nextId();
  set({ question: { id, questions }, activity: "waiting for your answer" });
  if (document.visibilityState === "hidden") void import("./notify").then((n) => n.agentPing(questions[0].question.slice(0, 200), "question")).catch(() => {});
  return new Promise<string[]>((resolve, reject) => {
    const done = () => { if (asking?.id === id) asking = null; if (state.question?.id === id) set({ question: null }); };
    asking = { id, resolve: (a) => { done(); resolve(a); }, reject: (e) => { done(); reject(e); } };
    signal?.addEventListener("abort", () => { if (asking?.id === id) asking.reject(new DOMException("Stopped", "AbortError")); }, { once: true });
  });
}
/**
 * The person's answers to the open questions, one per question, in order. A secret's answer is
 * stored for the project (src/secrets.ts) here, and the agent gets only a note in its place.
 */
export async function answerQuestion(answers: string[]) {
  const qs = state.question?.questions ?? [];
  if (qs.some((q) => q.secret)) {
    const { setSecret } = await import("@/secrets");
    answers = await Promise.all(answers.map(async (a, i) => {
      const name = qs[i]?.secret;
      if (!name) return a;
      if (!a.trim() || a === DECIDE) return `(not given: ${name} is not set)`;
      try { await setSecret(name, a.trim()); return `(saved as ${name}; read it as process.env.${name} in server code)`; }
      catch (e) { return `(not saved: ${(e as Error).message})`; }
    }));
  }
  asking?.resolve(answers);
}
/** The question card's "Decide for me". */
export const DECIDE = "No preference: decide for me.";

// --- boot ------------------------------------------------------------------------------
export async function start() {
  // The Chat reads its transcript at once, for the project open last time: it needs only
  // IndexedDB, not Linux (which tells which project is open, and corrects this if it changed).
  // The project in the address (/app/<id>, src/projectUrl.ts) comes first.
  const lastProject = urlProject() ?? prefs.get<string | null>("project", null);
  if (lastProject) { set({ projectId: lastProject }); void loadChat(); }
  // The project switcher shows the list from last time at once; Linux corrects it when it's up.
  const lastList = prefs.get<linux.Project[]>("projects", []);
  if (lastList.length && !state.projects.length) set({ projects: lastList.map((p) => ({ ...p, elsewhere: false })) });
  void refreshPrices();
  // Whether ChatGPT and the other sign-ins (src/ui/oauth) are signed in, read from IndexedDB.
  // Their status isn't in the store, so a fresh settings object makes the setup card and
  // model picker look again once they're read; until then a reload showed "Sign in".
  void Promise.all([loadCredentials().catch(() => null), loadSignIns()])
    .then(() => set((s) => ({ settings: { ...s.settings } })));
  void relayAvailable().then((up) => {
    setRelayUp(up);
    agentPair = undefined; // the next turn picks the route again
    set({ relay: up });
  });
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
    // disk is read through it (public/disk-sw.js) and not stitched by the Worker.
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
    linuxUp();
    // fx's guide to this machine, and the project's AGENTS.md about the project only (fxEnvironment.ts).
    void installGuides().catch((e) => console.warn("[factory] could not put the guides in place", e));
    void syncUserSkills().catch((e) => console.warn("[factory] could not put the added guides on the disk", e));
    linux.onPreviewHealth((h, note) => {
      const was = state.previewHealth;
      set({ previewHealth: h, previewNote: note ?? null });
      // Brought back by the watchdog: load the preview on it again.
      if (h === "up" && was === "restarting" && state.lane === "turbo" && state.viewing === null) {
        const at = heldRoute ?? undefined;
        heldRoute = null;
        void show(at, true);
      }
    });
     refreshTouched();
    // Files written outside the agent and the editor (a shell, fx) count too.
    linux.onFilesChanged(refreshTouched);
    // next dev now, so the preview runs on it as soon as it can (a restored snapshot has it running already).
    void adoptNext(true);

    await refreshProjects();
    void syncInstructions(state.projectId ?? "default").catch(() => {});
    // Already read for this project before Linux was up: only read again if it is another one.
    if (loadedFor !== state.projectId) await loadChat();

    // Beside the first build, not before it: git runs on the emulated CPU.
    void openHistory();
    const t1 = performance.now();
    step("build", { state: "active" });
    await show(prefs.get("route", "/"));
    step("build", { state: "done", ms: Math.round(performance.now() - t1) });
    set({ phase: "ready" });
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

// --- projects ---------------------------------------------------------------------------
/** Where the open project's Chat transcript is kept ("checkpoint" and "before" only in older versions). */
const chatKey = (what: "items" | "drawn" | "checkpoint" | "before") => `chat.${state.projectId ?? "default"}.${what}`;

let loadedFor: string | null = null;
async function loadChat() {
  const project = state.projectId;
  const p = project ?? "default";
  const [items, conv, drawn, legacyCp, legacyBefore, cut] = await Promise.all([
    kv.get<ChatItem[]>(chatKey("items")),
    readConversation(p),
    kv.get<ChatDrawn>(chatKey("drawn")).catch(() => undefined),
    kv.get<Uint8Array>(chatKey("checkpoint")).catch(() => undefined),
    kv.get<Uint8Array | null>(chatKey("before")).catch(() => undefined),
    cutTurn(p),
  ]);
  let history = conv.history;
  let shown = drawn ?? null;
  let before = drawn?.before;
  cpMeta = drawn?.meta;
  // The Chat once kept a copy of the conversation of its own: it moves into fx's session, once.
  const legacy = readCheckpoint(legacyCp ?? undefined);
  if (legacy) {
    if (!history.length && legacy.history.length) {
      history = legacy.history;
      await writeConversation(p, history, legacy.meta?.model ?? state.settings.model).catch(() => {});
    }
    shown ??= drawnOf(legacy.history);
    before ??= readCheckpoint(legacyBefore ?? undefined)?.history.length;
    cpMeta ??= legacy.meta;
    void Promise.all([kv.del(chatKey("checkpoint")), kv.del(chatKey("before"))]).catch(() => {});
  }
  // fx's session is the conversation: a transcript drawn from another one is drawn again from it.
  let list = items ?? [];
  const redrawn = !inStep(shown, drawnOf(history)) && (history.length > 0 || list.length > 0);
  if (redrawn) {
    list = fxItems(history, { id: () => nextId(), preset: state.settings.preset, model: conv.model });
    void dropTurn(p);
  }
  seq = Math.max(seq, 0, ...list.map((c) => c.id));
  savedCheckpoint = history.length ? await checkpointOf(history, metaNow()) : undefined;
  // An fx turn shown from the project before is not this one's (terminalStep).
  chatBeforeFx = null;
  fxIds.clear();
  if (state.fxTurn) set({ fxTurn: false });
  // A turn a reload cut short: it carries on once Linux is up (resumeAfterReload), unless it
  // has had its tries. Nothing of it still runs.
  const asked = list.findLast((c) => c.kind === "user");
  const stopped = !redrawn && !!asked && (list.at(-1)!.kind !== "meta" || cut !== "none");
  // Retry starts the last Chat turn again from where it began; a cut turn, from all of it.
  beforeCheckpoint = stopped ? savedCheckpoint : history.length ? await checkpointOf(history.slice(0, Math.min(before ?? history.length - 1, history.length)), metaNow()) : undefined;
  if (stopped) {
    list = list.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" as const } : c));
    if (cut === "spent") {
      list.push({ kind: "meta", id: nextId(), text: "Stopped by a reload.", tone: "muted" });
      void dropTurn(p);
    }
  }
  if (stopped || redrawn) void kv.set(chatKey("items"), list).catch(() => {});
  if (redrawn || legacy) void saveDrawn(history).catch(() => {});
  agentPair = undefined;
  if (state.projectId !== project) return; // another project opened meanwhile: its read wins
  loadedFor = project;
  set({ chat: list, chatReady: true });
  if (stopped && cut !== "spent") resumeAfterReload(p, asked);
}

/**
 * A turn a reload cut short carries on from where it was, once this tab has Linux and the
 * project and a model is ready: its steps so far go back into the conversation, and the agent
 * is told to continue (src/ui/resumeTurn.ts). It shows as running meanwhile, and Stop stops it.
 */
function resumeAfterReload(project: string, asked: Extract<ChatItem, { kind: "user" }>) {
  const here = () => (state.projectId ?? "default") === project;
  const end = (why: GiveUp | "spent") => {
    cancelResume = null;
    pendingResume = null;
    // Linux failed, or another project opened instead: the turn can still carry on next time.
    if (why !== "failed") void dropTurn(project);
    set({ busy: false, activity: "", turnStartedAt: null, turnNote: null });
    if (!here()) return;
    push({ kind: "meta", id: nextId(), text: why === "stopped" ? "Stopped." : "Stopped by a reload.", tone: "muted" });
    void kv.set(chatKey("items"), state.chat).catch(() => {});
  };
  cancelResume?.();
  set({ busy: true, activity: "", turnStartedAt: Date.now(), turnNote: "Picking up where it left off" });
  cancelResume = whenReady({
    project,
    ready: () => here() && state.linuxReady,
    failed: () => !here() || state.phase === "error",
    blocked: cannotSend,
    subscribe,
    giveUp: end,
    async run() {
      cancelResume = null;
      const r = await prepareResume(project, beforeCheckpoint, asked, state.settings.model.trim()).catch(() => null);
      if (!r || !here()) return end("spent");
      pendingResume = r;
      try { if (await send(asked.text)) end("blocked"); } catch (e) { console.warn("[factory] could not carry the turn on", e); end("failed"); }
    },
  });
}

// Another tab opened, closed, made, renamed or deleted a project: the list here follows.
void import("@/projects").then(({ onProjectsChanged }) => onProjectsChanged(() => { if (state.phase !== "booting") void refreshProjects(); }));

export async function refreshProjects() {
  try {
    const projects = linux.listProjects ? await linux.listProjects() : [];
    set({ projects, projectId: projects.find((p) => p.current)?.id ?? state.projectId ?? "default" });
    prefs.set("project", state.projectId);
    showProjectInUrl(projects.some((p) => p.id === state.projectId) ? state.projectId : null);
    prefs.set("projects", projects);
  } catch (e) {
    console.warn("[factory] projects", e);
    set({ projectId: state.projectId ?? "default" });
  }
}

/** After the guest's files changed under the views: the open project is another one. */
export const projectChanged = () => opened();
async function opened() {
  void installGuides().catch(() => {}); // the project just opened may carry the older AGENTS.md
  stop();
  versions = [];
  publishVersions();
  prefs.set("route", "/");
  await refreshProjects();
  void syncInstructions(state.projectId ?? "default").catch(() => {});
  set({ chatReady: false });
  await loadChat();
  await openHistory();
  set((s) => ({ viewing: null, projectRev: s.projectRev + 1, filesRev: s.filesRev + 1, buildError: null }));
  // Back from a WordPress project to an app that never had next dev this visit: start it now.
  if (!state.turboReady && !linux.nextIsPaused()) void adoptNext(true);
  // next dev sees the swapped files a moment after they land: until then "/" is its 404.
  if (state.lane === "turbo" && !linux.nextIsPaused()) {
    const until = performance.now() + 15_000;
    while (performance.now() < until) {
      const r = await fetchApp("/preview", { method: "HEAD", signal: AbortSignal.timeout(5000) }).catch(() => null);
      void r?.arrayBuffer().catch(() => {});
      if (r && r.status !== 404) break;
      await sleep(400);
    }
  }
  await show("/", true);
}

/**
 * The frame off the app while its files are swapped (another project opening, or this one going
 * to another tab): left on it, Next's client reloads onto the half-swapped app and shows its 404,
 * or keeps asking a dev server that has stopped. opened() loads it again. Returns the route it was on.
 */
export function parkPreview(): string {
  const route = currentRoute();
  if (iframe && state.lane === "turbo") iframe.src = "about:blank";
  return route;
}
export async function openProject(id: string) {
  // The open one, unless it moved to another tab and is coming back (src/ui/projectMove.ts).
  if (id === state.projectId && linux.openProjectId() === id) return;
  const route = parkPreview();
  try {
    await linux.switchProject(id);
  } catch (e) {
    void show(route, true);
    if (e instanceof Error && e.name === "ProjectOpenElsewhereError") { set({ notice: "That project is open in another tab." }); await refreshProjects(); return; }
    throw e;
  }
  await opened();
}

export async function newProject(name: string) {
  const route = parkPreview();
  await linux.createProject(name).catch((e: unknown) => { void show(route, true); throw e; });
  await opened();
}

export async function renameProject(id: string, name: string) {
  await linux.renameProject(id, name);
  await refreshProjects();
}

export async function deleteProject(id: string) {
  // The open one: this tab moves to the latest other project here (or a new one) first.
  if (id === state.projectId) {
    const next = [...state.projects].filter((p) => p.id !== id && !p.elsewhere).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (next) await openProject(next.id);
    else await newProject(projectName(state.projects.map((p) => p.name)));
  }
  await dropProject(id);
  await refreshProjects();
}

/** Several projects, one after another, with one refresh at the end. */
export async function deleteProjects(ids: string[]) {
  try { for (const id of ids) await dropProject(id); } finally { await refreshProjects(); }
}

async function dropProject(id: string) {
  await linux.deleteProject(id);
  await Promise.all([kv.del(`chat.${id}.items`), kv.del(`chat.${id}.drawn`), kv.del(`chat.${id}.checkpoint`), kv.del(`chat.${id}.before`)]);
  void import("@/store").then((s) => s.saveVersions(id, [])).catch(() => {});
  void import("./checkpoints").then((m) => m.dropCheckpoints(id)).catch(() => {});
  void import("@/secrets").then((s) => s.dropSecrets(id)).catch(() => {});
  const { clearFx } = await import("./fxHost");
  await clearFx(id);
}

// --- a shared session (src/collab/session.ts) -------------------------------------------------
/** The room's transcript becomes this tab's (kept with the project only when it is ours). */
export function adoptChat(items: ChatItem[], keep: boolean) {
  seq = Math.max(seq, ...items.map((c) => c.id));
  set({ chat: items });
  if (keep) void kv.set(chatKey("items"), items).catch(() => {});
}

/** The disk now holds another project (a shared session's, or ours again after one): the views start over on it. */
export async function openSharedProject(id: string) {
  set({ projectId: id });
  await opened();
}

/** Reloads the preview as it is (the user's rebuild). */
export const reload = () => void show(undefined, true);
/** Opens a page of the app in the preview, from the address field. */
export const openRoute = (path: string) => void show("/" + path.trim().replace(/^\/+/, ""));

// For the scripts in scripts/ and the console.
Object.assign(window, {
  factory: {
    exec, readFile, writeFile, show, check, setLane, fetchApp, nextLog, send, redoLast, newChat,
    /** v0id-browser over MCP: `await factory.mcp.call("get_window_state")`, `factory.mcp.tools()`. */
    mcp: {
      tools: async () => (await (await browserMcp()).client.listTools()).tools,
      call: async (name: string, args: Record<string, unknown> = {}) => (await browserMcp()).client.callTool({ name, arguments: args }),
    },
    rebuild: (at?: string) => show(at),
    restartPreview, repairDisk, saveProjects, resetLinux, takeDiskHere,
    /** The agent's question card, for scripts: resolves with the answers. */
    ask: (questions: import("@/agent").AskQuestion[]) => askUser(questions),
    get phase() { return state.phase === "booting" ? "loading" : state.phase; },
    get lane() { return state.lane; },
    get turboReady() { return state.turboReady; },
    get build() { return build; },
    get versions() { return versions.length; },
    get previewRequests() { return previewRequests; },
    get state() { return state; },
    /** For scripts/ui-shots.mjs: puts the views in a state to look at. */
    _set: (patch: Partial<State>) => set(patch),
    pilot: { say, moveTo, rest },
    net: { netFetch, relayAvailable },
    projects: { open: openProject, create: newProject, rename: renameProject, remove: deleteProject, refresh: refreshProjects },
  },
});
