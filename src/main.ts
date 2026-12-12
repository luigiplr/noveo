import { apertureModels, canRunAgent, makeAgent, rememberScreenshot, runTurn, type AgentUi, type ModelRoute } from "./agent";
import { listenForPreview, previewRequests, probe, type Answer } from "./bridge";
import { buildInstant, shellHtml, type BuildResult, type Source } from "./instant";
import { bootPod, exec, listFiles, readFile, startNextDev, writeFile } from "./pod";
import { hasRunner, mirror, runnerCheck, runnerStatus, syncAll, waitForRunner } from "./runner";
import { loadVersions, saveVersions } from "./store";
import { act, moveTo, mountPilot, rest, say, type BrowserInput } from "./pilot";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = $<HTMLDivElement>("log");
const promptEl = $<HTMLTextAreaElement>("prompt");
const send = $<HTMLButtonElement>("send");
const stop = $<HTMLButtonElement>("stop");
const keyEl = $<HTMLInputElement>("key");
const modelEl = $<HTMLSelectElement>("model");
const iframe = $<HTMLIFrameElement>("preview");
const statusEl = $<HTMLDivElement>("status");
const meta = $<HTMLSpanElement>("meta");
mountPilot($("pane-preview"), iframe);

let podReady = false;
let runnerReady = false;
let busy = false;
let phase = "loading";

function status(p: string, detail?: string) {
  phase = p;
  statusEl.className = "status " + (p === "ready" ? "ready" : p === "error" ? "error" : p === "building" ? "busy" : "");
  $("status-text").textContent = detail ? `${p}: ${detail}` : p;
  $("boot-text").textContent = detail ? `${cap(p)}: ${detail}…` : `${cap(p)}…`;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- the key, kept in this browser only --------------------------------------
try {
  keyEl.value = localStorage.getItem("aiGatewayKey") ?? "";
  modelEl.value = localStorage.getItem("model") ?? modelEl.value;
} catch {}
keyEl.addEventListener("change", () => {
  try { localStorage.setItem("aiGatewayKey", keyEl.value.trim()); } catch {}
  agentPair = undefined;
});
modelEl.addEventListener("change", () => {
  try { localStorage.setItem(viaAperture ? "apertureModel" : "model", modelEl.value); } catch {}
  agentPair = undefined;
});

// --- models through Tailscale Aperture, when the dev server proxies it -------------
let viaAperture = false;
async function useAperture() {
  if (!__APERTURE__) return;
  try {
    const ids = await apertureModels();
    const saved = (() => { try { return localStorage.getItem("apertureModel"); } catch { return null; } })();
    // Aperture lists hundreds of models; offer the current Claude ones, under the id
    // spelling Aperture answers with (so libfx sees the model it asked for).
    const curated: Array<[string, string, string]> = [
      ["claude-sonnet-5-5", "anthropic/claude-sonnet-5.5", "Sonnet 5.5"],
      ["claude-opus-5-5", "anthropic/claude-opus-5.5", "Opus 5.5"],
      ["claude-haiku-5-5", "anthropic/claude-haiku-5.5", "Haiku 5.5"],
      ["claude-fable-5-2", "anthropic/claude-fable-5.2", "Fable 5.2"],
    ];
    const offered = curated.filter(([listed]) => ids.includes(listed));
    if (!offered.length) throw new Error("it serves none of the Claude 5 models");
    modelEl.replaceChildren(...offered.map(([, id, label]) => new Option(label, id)));
    modelEl.value = (saved && offered.some(([, id]) => id === saved) && saved) || offered[0][1];
    modelEl.title = "Model, through Tailscale Aperture (your tailnet identity, no key)";
    keyEl.hidden = true;
    viaAperture = true;
    $("route").textContent = "via Aperture";
  } catch (err) {
    console.warn("[factory] Aperture is configured but unusable; falling back to an AI Gateway key:", err);
    $("route").textContent = "Aperture unreachable";
  }
}

// --- app files: the live pod disk, or a saved version -------------------------------
type Version = { n: number; label: string; files: Map<string, string> };
let versions: Version[] = [];
let viewing: Version | null = null; // null: the live files

async function appFiles(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const f of await listFiles()) {
    if (f === "package-lock.json") continue;
    const text = await readFile(f);
    if (text !== null) files.set(f, text);
  }
  return files;
}

const podSource: Source = {
  read: readFile,
  routeFiles: async () => (await listFiles()).filter((f) => f.startsWith("app/")),
};
const versionSource = (v: Version): Source => ({
  read: async (p) => v.files.get(p) ?? (p.startsWith("node_modules/") ? readFile(p) : null),
  routeFiles: async () => [...v.files.keys()].filter((f) => f.startsWith("app/")),
});

async function snapshot(label: string) {
  const files = await appFiles();
  const prev = versions.at(-1);
  if (prev && prev.files.size === files.size && [...files].every(([k, v]) => prev.files.get(k) === v)) return;
  versions.push({ n: versions.length + 1, label, files });
  renderVersions();
  void saveVersions(versions.map((v) => ({ n: v.n, label: v.label, files: Object.fromEntries(v.files) })));
}

function renderVersions() {
  const el = $("versions");
  el.replaceChildren(
    ...versions.map((v) => {
      const b = document.createElement("button");
      b.textContent = `v${v.n}`;
      b.title = v.label;
      const live = v === versions.at(-1);
      b.classList.toggle("on", viewing ? viewing === v : live);
      b.onclick = () => {
        viewing = live ? null : v;
        renderVersions();
        void show();
      };
      return b;
    }),
  );
}

// --- side panel --------------------------------------------------------------
for (const t of document.querySelectorAll<HTMLButtonElement>(".tab")) {
  t.onclick = () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
    $("pane-preview").hidden = t.dataset.tab !== "preview";
    $("pane-terminal").hidden = t.dataset.tab !== "terminal";
  };
}

type Lane = "turbo" | "instant" | "pod";
let lane: Lane = hasRunner() ? "turbo" : "instant";
const laneButtons = [...document.querySelectorAll<HTMLButtonElement>(".lane button")];
// The in-pod next dev (webpack on Wasm SWC) hangs on its first compile; it stays
// reachable for debugging with ?podnext.
if (!new URLSearchParams(location.search).has("podnext")) laneButtons.find((b) => b.dataset.lane === "pod")?.remove();
if (!hasRunner()) laneButtons.find((b) => b.dataset.lane === "turbo")?.remove();
function setLane(next: Lane) {
  lane = next;
  document.querySelectorAll<HTMLButtonElement>(".lane button").forEach((x) => x.classList.toggle("on", x.dataset.lane === next));
}
setLane(lane);
for (const b of laneButtons) {
  b.onclick = async () => {
    setLane(b.dataset.lane as Lane);
    if (lane === "pod") {
      $("boot").hidden = false;
      $("boot-text").textContent = "Starting next dev in the pod (experimental: webpack on Wasm SWC hangs on its first compile)…";
      await startNextDev();
    }
    void show();
  };
}

/** The route the panel is on, without the lane's prefix. */
function currentRoute(): string {
  try {
    const p = iframe.contentWindow?.location.pathname ?? "";
    for (const base of ["/turbo", "/instant", "/preview"]) if (p === base || p.startsWith(base + "/")) return p.slice(base.length) || "/";
  } catch {}
  return "/";
}

// Runtime errors from the panel. It is same-origin in every lane, so its window can be
// watched directly; the instant shell also posts them.
let runtimeErrors: string[] = [];
const recordError = (s: string) => runtimeErrors.push(s.slice(0, 2000));
window.addEventListener("message", (e) => {
  if (e.source === iframe.contentWindow && e.data?.type === "instant-error") recordError(`${e.data.kind}: ${e.data.message}`);
});
function watchFrame() {
  try {
    const w = iframe.contentWindow as (Window & typeof globalThis) | null;
    if (!w || (w as any).__factoryWatched) return;
    (w as any).__factoryWatched = true;
    w.addEventListener("error", (e) => recordError(`error: ${(e.error && e.error.stack) || e.message}`));
    w.addEventListener("unhandledrejection", (e) => recordError(`unhandledrejection: ${(e.reason && e.reason.stack) || e.reason}`));
    const ce = w.console.error;
    w.console.error = (...a: unknown[]) => { recordError(`console.error: ${a.map(String).join(" ")}`); ce.apply(w.console, a); };
  } catch {}
}
iframe.addEventListener("load", () => {
  $("boot").hidden = true;
  watchFrame();
});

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
  return Promise.race([loaded, sleep(60_000).then(() => {})]);
}

let chain = Promise.resolve();
/**
 * Shows the app in the panel: a saved version in the tab (instant), or the live files in
 * the lane chosen. `at` opens that route; otherwise the panel stays on its route.
 */
function show(at?: string): Promise<void> {
  chain = chain.then(async () => {
    if (!podReady) return;
    const route = at ?? currentRoute();
    const useInstant = viewing !== null || lane === "instant";
    if (useInstant) {
      build = await buildInstant(viewing ? versionSource(viewing) : podSource);
      buildVersion++;
      $("url").textContent = (viewing ? `v${viewing.n} · ` : "") + (build.ok ? `in-tab build · ${build.ms} ms` : "in-tab build error");
      await load("/instant" + (route === "/" ? "" : route) + "?v=" + buildVersion);
    } else if (lane === "turbo") {
      $("url").textContent = runnerReady ? "next dev --turbopack" : "turbopack starting…";
      // HMR keeps an open page current; load only when the route changes or nothing is loaded.
      const want = "/turbo" + (route === "/" ? "" : route);
      if (at !== undefined || !iframe.contentWindow?.location.pathname.startsWith("/turbo")) await load(want);
    } else {
      $("url").textContent = "next dev in the pod (experimental)";
      await load("/preview" + (route === "/" ? "" : route) + "?t=" + Date.now());
    }
  });
  return chain;
}
let showTimer: number | undefined;
/** After a file write: the instant lane rebuilds; Turbopack hot-reloads by itself. */
const changed = () => {
  if (lane === "turbo" && !viewing) return;
  clearTimeout(showTimer);
  showTimer = window.setTimeout(() => void show(), 150);
};
$("reload").onclick = () => {
  if (lane === "turbo" && !viewing) void load("/turbo" + (currentRoute() === "/" ? "" : currentRoute()));
  else void show();
};

/** Sends every app file to the turbo runner, so it matches the pod (e.g. after `run`). */
async function syncRunner() {
  if (!hasRunner()) return;
  await syncAll(Object.fromEntries(await appFiles()));
}

/** What check_preview tells the agent. */
async function check(path?: string): Promise<string> {
  if (viewing) { viewing = null; renderVersions(); }
  const route = path ? (path.startsWith("/") ? path : "/" + path) : currentRoute();
  if (lane === "turbo") {
    await syncRunner();
    const server = await runnerCheck(route);
    await show(route);
    await sleep(1200); // hydration, effects, and the dev overlay
    let text = "", overlay = "";
    try {
      const doc = iframe.contentDocument;
      text = doc?.body?.innerText ?? "";
      overlay = (doc?.querySelector("nextjs-portal") as HTMLElement | null)?.shadowRoot?.textContent?.trim() ?? "";
    } catch {}
    const parts = [`next dev --turbopack answered ${server.status} for ${route} in ${server.ms} ms.`];
    if (server.errors.length) parts.push(`SERVER/BUILD ERRORS\n${server.errors.slice(-12).join("\n")}`);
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
  return `Built in the tab in ${build.ms} ms.\n\n${errors}\n\nRendered text (${route}):\n${text.slice(0, 3000) || "(empty page)"}`;
}

// --- chat --------------------------------------------------------------------
for (const c of document.querySelectorAll<HTMLButtonElement>(".chip")) c.onclick = () => { promptEl.value = c.dataset.eg!; promptEl.focus(); };
promptEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) $<HTMLFormElement>("composer").requestSubmit();
});

function add(cls: string, text = "") {
  const el = document.createElement("div");
  el.className = cls;
  el.textContent = text;
  log.append(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

let agentPair: ReturnType<typeof makeAgent> | undefined;
let agentFull = false;
let controller: AbortController | undefined;

$<HTMLFormElement>("composer").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = promptEl.value.trim();
  if (!text || busy) return;
  const key = keyEl.value.trim();
  const route: ModelRoute | null = viaAperture ? { kind: "aperture" } : key ? { kind: "gateway", apiKey: key } : null;
  if (!route) { keyEl.focus(); meta.textContent = "Paste an AI Gateway key first."; return; }
  if (!canRunAgent()) { meta.textContent = "This browser lacks WebAssembly JSPI; use a recent Chrome."; return; }
  if (!podReady) { meta.textContent = "Wait for the pod to be ready."; return; }

  log.querySelector(".hint")?.remove();
  add("msg user", text);
  promptEl.value = "";
  busy = true; send.disabled = true; stop.hidden = false;
  status("building", modelEl.selectedOptions[0].text);
  if (viewing) { viewing = null; renderVersions(); void show(); }

  let reply: HTMLDivElement | null = null;
  const tools = new Map<string, HTMLDivElement>();
  const ui: AgentUi = {
    text(delta) {
      reply ??= add("msg agent") as HTMLDivElement;
      reply.textContent += delta;
      log.scrollTop = log.scrollHeight;
    },
    toolStart(id, name, input) {
      reply = null;
      const i0 = (input ?? {}) as Record<string, string>;
      const doing: Record<string, string> = { write_file: `writing ${i0.path}`, edit_file: `editing ${i0.path}`, read_file: `reading ${i0.path}`, list_files: "looking at the files", check_preview: `checking ${i0.path ?? "the page"}`, run: `$ ${String(i0.command ?? "").slice(0, 40)}` };
      if (doing[name]) {
        say(doing[name]);
        // Off to the side while it works on files, so it never covers the page.
        if (name !== "check_preview") void moveTo(Math.max(40, iframe.clientWidth - 230), 28);
      }
      const el = add("tool") as HTMLDivElement;
      const i = (input ?? {}) as Record<string, unknown>;
      const arg = (i.path ?? i.command ?? "") as string;
      el.innerHTML = `<span class="s"></span><span class="n"></span><span class="a"></span>`;
      el.querySelector(".n")!.textContent = name;
      el.querySelector(".a")!.textContent = arg;
      tools.set(id, el);
    },
    toolEnd(id, _name, isError, content) {
      const el = tools.get(id);
      el?.classList.add(isError ? "err" : "done");
      if (el && content) el.title = content.slice(0, 2000);
    },
    changed,
    check,
    async browser(input: BrowserInput) {
      if (viewing) { viewing = null; renderVersions(); }
      if (input.action === "goto") {
        say(`open ${input.path ?? "/"}`);
        await show(input.path ?? "/");
        await sleep(600);
        let text = "";
        try { text = iframe.contentDocument?.body?.innerText ?? ""; } catch {}
        return `Opened ${input.path ?? "/"}. Page text:\n${text.slice(0, 800)}`;
      }
      const r = await act(input);
      // Through Aperture the image reaches the model by a marker (see apertureFetch).
      if (typeof r !== "string" && viaAperture) {
        const marker = rememberScreenshot(`data:${r.images[0].mimeType};base64,${r.images[0].data}`);
        return { ...r, text: `${marker} ${r.text}` };
      }
      return r;
    },
  };

  // The prompt says what the panel can run: all of Next.js once the runner is up.
  const full = hasRunner() && runnerReady;
  if (agentPair && agentFull !== full) agentPair = undefined;
  agentFull = full;
  agentPair ??= makeAgent(route, modelEl.value, ui, full);
  controller = new AbortController();
  const t0 = performance.now();
  try {
    const r = await runTurn(agentPair.session(), text, ui, controller.signal);
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    const usage = r.usage ? ` · ${r.usage.inputTokens ?? "?"} in / ${r.usage.outputTokens ?? "?"} out` : "";
    add("turnmeta", `${r.stopReason} in ${secs}s${usage}${r.error ? " · " + JSON.stringify(r.error) : ""}`);
    // AI Gateway answers a bad key with a 401 that carries no CORS header, so the
    // browser can only report a failed fetch.
    if (JSON.stringify(r.error ?? "").includes("HostStreamFailed"))
      add("turnmeta", "The model request failed before any reply. Most often the AI Gateway key is wrong or expired; the browser console has the network error.");
  } catch (err) {
    add("turnmeta", `error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    busy = false; send.disabled = false; stop.hidden = true;
    say("done");
    rest();
    status("ready");
    await syncRunner();
    await show();
    await snapshot(text);
  }
});
stop.onclick = () => controller?.abort();

// --- boot ----------------------------------------------------------------------
async function startRunner() {
  if (!hasRunner()) return;
  await syncRunner();
  const ok = await waitForRunner((s) => {
    if (lane === "turbo") $("url").textContent = s.state === "ready" ? "next dev --turbopack" : `turbopack: ${s.detail || s.state}`;
  });
  runnerReady = ok;
  if (!ok) {
    const s = await runnerStatus();
    console.warn("[factory] turbo runner unavailable; using the in-tab build", s);
    laneButtons.find((b) => b.dataset.lane === "turbo")?.setAttribute("disabled", "");
    if (lane === "turbo") setLane("instant");
  }
  if (lane === "turbo" || !ok) await show("/");
}

async function start() {
  if (!("serviceWorker" in navigator)) throw new Error("Service Workers are unavailable.");
  void useAperture();
  await navigator.serviceWorker.register("/preview-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  listenForPreview(instantAnswer);
  navigator.serviceWorker.startMessages();
  const t0 = performance.now();
  await bootPod($("console"), status);
  podReady = true;
  meta.textContent = `pod ready in ${((performance.now() - t0) / 1000).toFixed(1)}s`;
  const saved = await loadVersions();
  if (saved.length) {
    versions = saved.map((v) => ({ n: v.n, label: v.label, files: new Map(Object.entries(v.files)) }));
    renderVersions();
  }
  if (lane === "instant") await show("/");
  await startRunner();
  await snapshot("starter app");
}

start().catch((err) => {
  console.error(err);
  status("error", err instanceof Error ? err.message : String(err));
});

// For scripts/smoke.mjs and the console.
Object.assign(window, {
  factory: {
    exec, readFile, writeFile, probe, show, check, startNextDev, syncRunner, mirror, setLane, act,
    rebuild: (at?: string) => show(at),
    get phase() { return phase; },
    get lane() { return lane; },
    get runnerReady() { return runnerReady; },
    get build() { return build; },
    get versions() { return versions.length; },
    get previewRequests() { return previewRequests; },
  },
});
