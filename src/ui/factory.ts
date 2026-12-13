// The factory's behaviour, without the views: booting Linux and the preview, the lanes,
// versions, check_preview, and a Chat turn with the agent. It is main.ts's old wiring
// behind a small store that the React views read (useFactory) and call.
import { useSyncExternalStore } from "react";
import { canRunAgent, makeAgent, needsImageMarkers, rememberScreenshot, runTurn, type AgentUi, type ModelRoute } from "@/agent";
import { listenForPreview, previewRequests, type Answer } from "@/bridge";
import { buildInstant, shellHtml, type BuildResult, type Source } from "@/instant";
import { bootLinux, exec, fetchApp, listFiles, nextLog, readFile, startNext, writeFile } from "@/linux";
import { act, moveTo, mountPilot, rest, say, type BrowserInput } from "@/pilot";
import { loadVersions, saveVersions } from "@/store";
import * as linux from "@/linux";
import { headerRecord, loadSettings, modelLabel, problems, saveSettings, setRelayUp, viaTunnel, type ModelSettings } from "./settings";
import { relayAvailable } from "@/net";
import { kv } from "./kv";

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
export type ChatItem =
  | { kind: "user"; id: number; text: string }
  | { kind: "agent"; id: number; text: string }
  | { kind: "tool"; id: number; callId: string; name: string; arg: string; state: "run" | "done" | "error"; detail?: string }
  | { kind: "meta"; id: number; text: string; tone?: "error" | "muted" };

export type State = {
  phase: "booting" | "ready" | "error";
  error: string | null;
  steps: BootStep[];
  bootMs: number | null;
  linuxReady: boolean;
  turboReady: boolean;
  turboStartedAt: number | null;
  turboMs: number | null;
  lane: Lane;
  versions: { n: number; label: string }[];
  viewing: number | null;
  /** What the preview shows: "instant · 140 ms", "next dev --turbopack · 80 ms"... */
  location: string;
  route: string;
  buildError: string | null;
  frame: { loaded: boolean; blank: boolean };
  busy: boolean;
  /** What the agent's cursor says it is doing. */
  activity: string;
  turnStartedAt: number | null;
  chat: ChatItem[];
  notice: string | null;
  filesRev: number;
  settings: ModelSettings;
  /** The app projects on the guest's disk, newest first, and the open one. */
  projects: linux.Project[];
  projectId: string | null;
  /** Bumps when another project opens: the terminal and the editor start over. */
  projectRev: number;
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
  turboStartedAt: null,
  turboMs: null,
  lane: "instant", // until Turbopack's first compile is done
  versions: [],
  viewing: null,
  location: "",
  route: "/",
  buildError: null,
  frame: { loaded: false, blank: true },
  busy: false,
  activity: "",
  turnStartedAt: null,
  chat: [],
  notice: null,
  filesRev: 0,
  settings: loadSettings(),
  projects: [],
  projectId: null,
  projectRev: 0,
  relay: null,
};

const listeners = new Set<() => void>();
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  for (const l of listeners) l();
}
export const getState = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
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
  iframe.addEventListener("load", () => {
    set({ frame: { loaded: true, blank: isBlank() } });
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
    const w = iframe.contentWindow as (Window & typeof globalThis) | null;
    if (!w || (w as any).__factoryWatched) return;
    (w as any).__factoryWatched = true;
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
type Version = { n: number; label: string; files: Map<string, string> };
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

const publishVersions = () => set({ versions: versions.map((v) => ({ n: v.n, label: v.label })) });

async function snapshot(label: string) {
  const files = await appFiles();
  const prev = versions.at(-1);
  if (prev && prev.files.size === files.size && [...files].every(([k, v]) => prev.files.get(k) === v)) return;
  versions.push({ n: versions.length + 1, label, files });
  publishVersions();
  void saveVersions(versions.map((v) => ({ n: v.n, label: v.label, files: Object.fromEntries(v.files) })));
}

/** Views a saved version (null: the live files). The newest version is the live one. */
export function viewVersion(n: number | null) {
  const live = n === null || n === versions.at(-1)?.n;
  set({ viewing: live ? null : n });
  void show();
}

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
    set({ notice: "Next.js is still starting; the instant preview shows the app meanwhile." });
    return;
  }
  prefs.set("lane", next);
  set({ lane: next, notice: null });
  void show();
}

let build: BuildResult | undefined;
let buildVersion = 0;

function instantAnswer(path: string): Answer {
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

let chain = Promise.resolve();
/**
 * Shows the app: a saved version (instant), or the live files in the lane chosen. In the
 * Turbopack lane the open page hot-reloads over the guest WebSocket, so it is loaded again
 * only on a route change, a lane or version switch, or `force` (the user's rebuild).
 */
export function show(at?: string, force = false): Promise<void> {
  chain = chain.then(async () => {
    if (!state.linuxReady || !iframe) return;
    const route = at ?? currentRoute();
    const tail = route === "/" ? "" : route;
    const v = viewingVersion();
    if (v || state.lane === "instant") {
      build = await buildInstant(v ? versionSource(v) : liveSource);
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
      const t0 = performance.now();
      await load("/preview" + tail);
      set({ route, buildError: null, location: `next dev --turbopack · ${Math.round(performance.now() - t0)} ms` });
    }
  }).catch((e) => console.error("[factory] show", e));
  return chain;
}
let showTimer: number | undefined;
/** After a file write: the Instant lane rebuilds once the writes settle; Turbopack hot-reloads by itself. */
let touchTimer: number | undefined;
const changed = () => {
  set((s) => ({ filesRev: s.filesRev + 1 }));
  clearTimeout(touchTimer);
  touchTimer = window.setTimeout(() => void linux.touchProject?.().then(refreshProjects).catch(() => {}), 1500);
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
    const parts = [`next dev --turbopack answered ${status} for ${route} in ${ms} ms.`];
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

// --- settings --------------------------------------------------------------------------
export function updateSettings(next: ModelSettings) {
  saveSettings(next);
  agentPair = undefined; // the next turn starts an agent on the new provider
  set({ settings: next });
}

export function routeOf(s: ModelSettings): ModelRoute | null {
  const headers = headerRecord(s);
  const tunnel = viaTunnel(s);
  if (s.preset === "gateway") return s.apiKey.trim() ? { kind: "gateway", apiKey: s.apiKey.trim(), headers, tunnel } : null;
  return { kind: "openai", name: s.preset === "custom" ? "custom" : s.preset, baseUrl: s.baseUrl, apiKey: s.apiKey, headers, tunnel };
}

// --- chat ------------------------------------------------------------------------------
let agentPair: ReturnType<typeof makeAgent> | undefined;
/** The Chat conversation after its last turn: a new agent (a reload, another model source) continues it. */
let savedCheckpoint: Uint8Array | undefined;
let agentFull = false;
let controller: AbortController | undefined;

const push = (item: ChatItem) => set((s) => ({ chat: [...s.chat, item] }));
const patchItem = (id: number, patch: Partial<ChatItem>) =>
  set((s) => ({ chat: s.chat.map((c) => (c.id === id ? ({ ...c, ...patch } as ChatItem) : c)) }));

/** What the cursor's badge says for a tool. */
function doing(name: string, input: Record<string, unknown>): string | null {
  const s = (k: string) => String(input[k] ?? "");
  switch (name) {
    case "write_file": return `writing ${s("path")}`;
    case "edit_file": return `editing ${s("path")}`;
    case "read_file": return `reading ${s("path")}`;
    case "list_files": return "looking at the files";
    case "check_preview": return `checking ${s("path") || "the page"}`;
    case "run": return `$ ${s("command").slice(0, 40)}`;
    default: return null;
  }
}

/** Starts a Chat turn. Returns why it can't, or null. */
export async function send(text: string): Promise<string | null> {
  text = text.trim();
  if (!text || state.busy) return null;
  const s = state.settings;
  const route = routeOf(s);
  const blocking = problems(s).find((p) => p.level === "error");
  if (!route) return "Paste an AI Gateway key in Settings first.";
  if (blocking) return blocking.text;
  if (!canRunAgent()) return "This browser lacks WebAssembly JSPI; use a recent Chrome.";
  if (!state.linuxReady) return "Linux is still booting; one moment.";

  push({ kind: "user", id: nextId(), text });
  set({ busy: true, activity: "thinking", turnStartedAt: Date.now() });
  say("thinking");
  if (state.viewing !== null) { set({ viewing: null }); void show(); }

  let reply: number | null = null;
  const tools = new Map<string, number>();
  const ui: AgentUi = {
    text(delta) {
      if (reply === null) {
        reply = nextId();
        push({ kind: "agent", id: reply, text: delta });
      } else {
        const id = reply;
        set((st) => ({ chat: st.chat.map((c) => (c.id === id && c.kind === "agent" ? { ...c, text: c.text + delta } : c)) }));
      }
    },
    toolStart(callId, name, input) {
      reply = null;
      const i = (input ?? {}) as Record<string, unknown>;
      const d = doing(name, i);
      if (d) {
        say(d);
        set({ activity: d });
        // Off to the side while it works on files, so it never covers the page.
        if (name !== "check_preview" && iframe) void moveTo(Math.max(40, iframe.clientWidth - 230), 28);
      } else if (name === "browser") {
        set({ activity: String(i.action ?? "using the page") });
      }
      const arg = name === "browser" ? `${i.action} ${i.target ?? i.path ?? i.text ?? ""}`.trim() : String(i.path ?? i.command ?? "");
      const id = nextId();
      tools.set(callId, id);
      push({ kind: "tool", id, callId, name, arg, state: "run" });
    },
    toolEnd(callId, _name, isError, content) {
      const id = tools.get(callId);
      if (id) patchItem(id, { state: isError ? "error" : "done", detail: content?.slice(0, 4000) });
    },
    changed,
    check,
    async browser(input: BrowserInput) {
      if (state.viewing !== null) set({ viewing: null });
      if (input.action === "goto") {
        say(`open ${input.path ?? "/"}`);
        await show(input.path ?? "/", true);
        await sleep(600);
        let t = "";
        try { t = iframe.contentDocument?.body?.innerText ?? ""; } catch {}
        return `Opened ${input.path ?? "/"}. Page text:\n${t.slice(0, 800)}`;
      }
      const r = await act(input);
      // On an OpenAI-compatible provider the image reaches the model by a marker (see imageFetch in agent.ts).
      if (typeof r !== "string" && needsImageMarkers(route)) {
        const marker = rememberScreenshot(`data:${r.images[0].mimeType};base64,${r.images[0].data}`);
        return { ...r, text: `${marker} ${r.text}` };
      }
      return r;
    },
  };

  // The prompt says what the panel runs: all of Next.js once Turbopack is up.
  if (agentPair && agentFull !== state.turboReady) agentPair = undefined;
  agentFull = state.turboReady;
  agentPair ??= makeAgent(route, s.model.trim(), ui, state.turboReady, savedCheckpoint);
  controller = new AbortController();
  const t0 = performance.now();
  try {
    const r = await runTurn(agentPair.session(), text, ui, controller.signal);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const usage = r.usage ? ` · ${r.usage.inputTokens ?? "?"} in / ${r.usage.outputTokens ?? "?"} out` : "";
    const err = r.error ? JSON.stringify(r.error) : "";
    push({ kind: "meta", id: nextId(), text: `${r.stopReason === "end_turn" ? "Done" : r.stopReason} in ${secs} s · ${modelLabel(s.model)}${usage}`, tone: err ? "error" : "muted" });
    if (err) push({ kind: "meta", id: nextId(), text: explain(err, s), tone: "error" });
  } catch (err) {
    push({ kind: "meta", id: nextId(), text: `error: ${err instanceof Error ? err.message : String(err)}`, tone: "error" });
  } finally {
    try {
      savedCheckpoint = await agentPair.session().checkpoint();
      await kv.set(chatKey("checkpoint"), savedCheckpoint);
    } catch (e) {
      console.warn("[factory] could not save the chat session", e);
    }
    // The transcript as it renders, with no tool still spinning.
    void kv.set(chatKey("items"), state.chat.map((c) => (c.kind === "tool" && c.state === "run" ? { ...c, state: "error" } : c)));
    set({ busy: false, activity: "", turnStartedAt: null });
    say("done");
    rest();
    await show();
    await snapshot(text);
    set((st) => ({ filesRev: st.filesRev + 1 }));
  }
  return null;
}

/** A turn's error in words, with what to do about it. */
function explain(err: string, s: ModelSettings): string {
  if (err.includes("HostStreamFailed") || /Failed to fetch|NetworkError/i.test(err)) {
    if (s.preset === "gateway") return "The model request failed before any reply. Most often the AI Gateway key is wrong or expired (its 401 carries no CORS header, so the browser only sees a failed fetch).";
    const cross = (() => { try { return new URL(s.baseUrl).origin !== location.origin; } catch { return false; } })();
    return cross
      ? `The browser could not complete the request to ${s.baseUrl}. If the server is up, it likely refuses cross-origin requests from ${location.origin}: allow this origin there, or proxy it through the dev server like /aperture. Details: ${err}`
      : `The model request failed: ${err}`;
  }
  return err;
}

export const stop = () => controller?.abort();
export const clearNotice = () => set({ notice: null });

// --- boot ------------------------------------------------------------------------------
export async function start() {
  void relayAvailable().then((up) => {
    setRelayUp(up);
    agentPair = undefined; // the next turn picks the route again
    set({ relay: up });
  });
  const t00 = performance.now();
  try {
    step("sw", { state: "active" });
    if (!("serviceWorker" in navigator)) throw new Error("Service Workers are unavailable in this browser.");
    await navigator.serviceWorker.register("/preview-sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    listenForPreview(instantAnswer, (r) =>
      fetchApp(r.path, { method: r.method, headers: r.headers, body: r.body && r.method !== "GET" && r.method !== "HEAD" ? r.body : undefined, redirect: "manual" }),
    );
    navigator.serviceWorker.startMessages();
    step("sw", { state: "done", ms: Math.round(performance.now() - t00) });

    const t0 = performance.now();
    step("kernel", { state: "active" });
    await bootLinux(() => {});
    step("kernel", { state: "done", ms: Math.round(performance.now() - t0) });
    set({ linuxReady: true, bootMs: Math.round(performance.now() - t0) });
    linuxUp();

    await refreshProjects();
    await loadChat();

    const saved = await loadVersions();
    if (saved.length) {
      versions = saved.map((v) => ({ n: v.n, label: v.label, files: new Map(Object.entries(v.files)) }));
      publishVersions();
    }
    const t1 = performance.now();
    step("build", { state: "active" });
    await show(prefs.get("route", "/"));
    step("build", { state: "done", ms: Math.round(performance.now() - t1) });
    set({ phase: "ready" });
    void snapshot("starter app");

    step("turbo", { state: "active" });
    set({ turboStartedAt: Date.now() });
    const ms = await startNext();
    step("turbo", { state: "done", ms });
    set({ turboReady: true, turboMs: ms });
    if (!state.busy && state.viewing === null && prefs.get("lane", "turbo") === "turbo") {
      set({ lane: "turbo", notice: null });
      await show();
    }
  } catch (err) {
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    set((s) => ({ phase: "error", error: message, projectId: s.projectId ?? "default", steps: s.steps.map((x) => (x.state === "active" ? { ...x, state: "error" } : x)) }));
  }
}

// --- projects ---------------------------------------------------------------------------
/** Where the open project's Chat transcript and session are kept. */
const chatKey = (what: "items" | "checkpoint") => `chat.${state.projectId ?? "default"}.${what}`;

async function loadChat() {
  const [items, cp] = await Promise.all([kv.get<ChatItem[]>(chatKey("items")), kv.get<Uint8Array>(chatKey("checkpoint"))]);
  seq = Math.max(seq, 0, ...(items ?? []).map((c) => c.id));
  savedCheckpoint = cp ?? undefined;
  agentPair = undefined;
  set({ chat: items ?? [] });
}

export async function refreshProjects() {
  try {
    const projects = linux.listProjects ? await linux.listProjects() : [];
    set({ projects, projectId: projects.find((p) => p.current)?.id ?? state.projectId ?? "default" });
  } catch (e) {
    console.warn("[factory] projects", e);
    set({ projectId: state.projectId ?? "default" });
  }
}

/** After the guest's files changed under the views: the open project is another one. */
async function opened() {
  stop();
  versions = [];
  publishVersions();
  prefs.set("route", "/");
  await refreshProjects();
  await loadChat();
  set((s) => ({ viewing: null, projectRev: s.projectRev + 1, filesRev: s.filesRev + 1, buildError: null }));
  await show("/", true);
  void snapshot("starter app");
}

export async function openProject(id: string) {
  if (id === state.projectId) return;
  await linux.switchProject(id);
  await opened();
}

export async function newProject(name: string) {
  await linux.createProject(name);
  await opened();
}

export async function renameProject(id: string, name: string) {
  await linux.renameProject(id, name);
  await refreshProjects();
}

export async function deleteProject(id: string) {
  await linux.deleteProject(id);
  await Promise.all([kv.del(`chat.${id}.items`), kv.del(`chat.${id}.checkpoint`)]);
  const { clearFx } = await import("./fxHost");
  await clearFx(id);
  await refreshProjects();
}

/** Reloads the preview as it is (the user's rebuild). */
export const reload = () => void show(undefined, true);

// For the scripts in scripts/ and the console.
Object.assign(window, {
  factory: {
    exec, readFile, writeFile, show, check, setLane, act, fetchApp, nextLog, send,
    rebuild: (at?: string) => show(at),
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
    projects: { open: openProject, create: newProject, rename: renameProject, remove: deleteProject, refresh: refreshProjects },
  },
});
