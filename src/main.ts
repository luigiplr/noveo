import { apertureModels, canRunAgent, makeAgent, runTurn, type AgentUi, type ModelRoute } from "./agent";
import { listenForPreview, previewRequests, probe, type Answer } from "./bridge";
import { buildInstant, shellHtml, type BuildResult, type Source } from "./instant";
import { bootPod, exec, listFiles, readFile, startNextDev, writeFile } from "./pod";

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

let podReady = false;
let busy = false;
let phase = "loading";

function status(p: string, detail?: string) {
  phase = p;
  statusEl.className = "status " + (p === "ready" ? "ready" : p === "error" ? "error" : p === "building" ? "busy" : "");
  $("status-text").textContent = detail ? `${p}: ${detail}` : p;
  $("boot-text").textContent = detail ? `${cap(p)}: ${detail}…` : `${cap(p)}…`;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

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
  try { localStorage.setItem("model", modelEl.value); } catch {}
  agentPair = undefined;
});

// --- models through Tailscale Aperture, when the dev server proxies it -------------
let viaAperture = false;
async function useAperture() {
  if (!__APERTURE__) return;
  try {
    const ids = await apertureModels();
    if (!ids.length) throw new Error("it lists no models");
    const saved = (() => { try { return localStorage.getItem("apertureModel"); } catch { return null; } })();
    // Aperture lists 313 models; offer the current Claude ones, under the id spelling
    // Aperture answers with (so libfx sees the model it asked for).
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
    modelEl.onchange = () => { try { localStorage.setItem("apertureModel", modelEl.value); } catch {} agentPair = undefined; };
    keyEl.hidden = true;
    viaAperture = true;
    $("route").textContent = "via Aperture";
  } catch (err) {
    console.warn("[factory] Aperture is configured but unusable; falling back to an AI Gateway key:", err);
    $("route").textContent = "Aperture unreachable";
  }
}

// --- sources: the live pod disk, or a saved version -----------------------------
type Version = { n: number; label: string; files: Map<string, string> };
const versions: Version[] = [];
let viewing: Version | null = null; // null: the live files

const podSource: Source = {
  read: readFile,
  routeFiles: async () => (await listFiles()).filter((f) => f.startsWith("app/")),
};
const versionSource = (v: Version): Source => ({
  read: async (p) => v.files.get(p) ?? (p.startsWith("node_modules/") ? readFile(p) : null),
  routeFiles: async () => [...v.files.keys()].filter((f) => f.startsWith("app/")),
});

async function snapshot(label: string) {
  const files = new Map<string, string>();
  for (const f of await listFiles()) {
    if (f === "package-lock.json") continue;
    const text = await readFile(f);
    if (text !== null) files.set(f, text);
  }
  const prev = versions.at(-1);
  if (prev && prev.files.size === files.size && [...files].every(([k, v]) => prev.files.get(k) === v)) return;
  versions.push({ n: versions.length + 1, label, files });
  renderVersions();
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
        rebuild();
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

let lane: "instant" | "next" = "instant";
for (const b of document.querySelectorAll<HTMLButtonElement>(".lane button")) {
  b.onclick = async () => {
    lane = b.dataset.lane as typeof lane;
    document.querySelectorAll(".lane button").forEach((x) => x.classList.toggle("on", x === b));
    if (lane === "instant") return rebuild();
    $("boot").hidden = false;
    $("boot-text").textContent = "Starting next dev in the pod. Webpack's first compile on a Wasm Node takes minutes…";
    const ms = await startNextDev();
    if (lane === "next") {
      meta.textContent = `next dev served its first page after ${(ms / 1000).toFixed(0)}s`;
      iframe.src = "/preview?t=" + Date.now();
    }
  };
}

let build: BuildResult | undefined;
let buildVersion = 0;
let runtimeErrors: string[] = [];
let loaded: Promise<void> = Promise.resolve();

function instantAnswer(path: string): Answer {
  if (path.startsWith("/instant/__bundle.js")) {
    return { status: 200, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" }, body: build?.ok ? build.js : "" };
  }
  return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: shellHtml(build, buildVersion) };
}

window.addEventListener("message", (e) => {
  if (e.source === iframe.contentWindow && e.data?.type === "instant-error") runtimeErrors.push(`${e.data.kind}: ${e.data.message}`);
});

let chain = Promise.resolve();
/** Rebuilds the instant lane and reloads the panel on the page it was showing. */
function rebuild(at?: string): Promise<void> {
  chain = chain.then(async () => {
    if (!podReady) return;
    build = await buildInstant(viewing ? versionSource(viewing) : podSource);
    buildVersion++;
    $("url").textContent = build.ok ? `/instant · ${build.ms} ms · ${build.files} files` : `/instant · build error`;
    if (lane !== "instant") return;
    let path = "/instant";
    try {
      const p = iframe.contentWindow?.location.pathname ?? "";
      if (p.startsWith("/instant")) path = p;
    } catch {}
    if (at !== undefined) path = "/instant" + (at.startsWith("/") ? at : "/" + at).replace(/\/$/, "");
    runtimeErrors = [];
    loaded = new Promise((r) => iframe.addEventListener("load", () => r(), { once: true }));
    iframe.src = path + "?v=" + buildVersion;
    await loaded;
  });
  return chain;
}
let rebuildTimer: number | undefined;
const rebuildSoon = () => {
  clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(rebuild, 150);
};
$("reload").onclick = () => (lane === "instant" ? rebuild() : (iframe.src = "/preview?t=" + Date.now()));
iframe.addEventListener("load", () => ($("boot").hidden = true));

/** What check_preview tells the agent. */
async function check(path?: string): Promise<string> {
  viewing = null;
  await rebuild(path);
  await new Promise((r) => setTimeout(r, 800)); // let effects and first renders settle
  if (!build) return "not built yet";
  if (!build.ok) return `BUILD FAILED\n${build.errors}`;
  let text = "";
  try { text = iframe.contentDocument?.body?.innerText ?? ""; } catch {}
  const errors = runtimeErrors.length ? `RUNTIME ERRORS\n${[...new Set(runtimeErrors)].slice(0, 8).join("\n")}\n\n` : "No runtime errors.\n\n";
  return `Built in ${build.ms} ms.\n${errors}Rendered text (${location.origin}${iframe.contentWindow?.location.pathname}):\n${text.slice(0, 3000) || "(empty page)"}`;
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
  if (viewing) { viewing = null; renderVersions(); }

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
    changed: () => rebuildSoon(),
    check,
  };

  agentPair ??= makeAgent(route, modelEl.value, ui);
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
    status("ready");
    await rebuild();
    await snapshot(text);
  }
});
stop.onclick = () => controller?.abort();

// --- boot ----------------------------------------------------------------------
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
  await rebuild();
  await snapshot("starter app");
}

start().catch((err) => {
  console.error(err);
  status("error", err instanceof Error ? err.message : String(err));
});

// For scripts/smoke.mjs and the console.
Object.assign(window, {
  factory: {
    exec, readFile, writeFile, probe, rebuild, check, startNextDev,
    get phase() { return phase; },
    get build() { return build; },
    get versions() { return versions.length; },
    get previewRequests() { return previewRequests; },
  },
});
