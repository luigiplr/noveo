// Runs an installed extension: its MCP server bundle in a sandboxed frame on another origin,
// through ext-apps' double-iframe sandbox proxy (public/ext-sandbox.html), and an MCP client
// to it over ext-apps' PostMessageTransport. Extension code never runs on Noveo's origin: the
// proxy is on its own origin, and the bundle runs inside it in a srcdoc frame with
// sandbox="allow-scripts" (an opaque origin), under a CSP that lets it reach only the hosts
// the person granted.
//
// The extension calls back into Noveo through noveo-host (./hostServer.ts), on the same
// channel in an envelope (./envelope.ts). It asks the person for a key with MCP elicitation,
// which Noveo only offers when secrets:request was granted (setSecretPrompt).
import { Client } from "@modelcontextprotocol/client";
import { PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { EXT_SANDBOX_ORIGIN } from "../../worker/headers";
import { EnvelopeTransport } from "./envelope";
import { createHostServer, type HostDeps } from "./hostServer";
import type { InstalledPlugin } from "./store";

/**
 * Where the sandbox proxy lives: worker/sandbox on workers.dev in production (its origin is
 * EXT_SANDBOX_ORIGIN, which the page's CSP also frames), the dev server's other name in dev.
 */
export function sandboxUrl(): string {
  // The dev server answers on localhost and 127.0.0.1: frame the proxy from the other name.
  const here = new URL(location.href);
  // Through portless (https://noveo.localhost): the dev server's own port on 127.0.0.1 is the other origin.
  if (here.hostname.endsWith(".localhost") && __DEV_PORT__) return `http://127.0.0.1:${__DEV_PORT__}/ext-sandbox.html`;
  if (here.hostname === "localhost" || here.hostname === "127.0.0.1") {
    here.hostname = here.hostname === "localhost" ? "127.0.0.1" : "localhost";
    return `${here.origin}/ext-sandbox.html`;
  }
  if (EXT_SANDBOX_ORIGIN) return `${EXT_SANDBOX_ORIGIN}/ext-sandbox.html`;
  // Never guess a domain.
  throw new Error("Plugin tools aren't set up on this site yet.");
}

/**
 * The page the extension's bundle runs in. The bootstrap gives it `globalThis.noveoHost`: a
 * Transport to noveo-host, and `file(path)` / `wasm(path)` for the WebAssembly the package ships
 * beside the bundle (./partFiles.ts toolAssets), asked of the host over the same channel
 * and compiled here, in the frame. It loads the bundle as a module from a blob, and says when the
 * module has finished loading, so Noveo connects only once the server is listening.
 */
function pageFor(bundle: Uint8Array): string {
  let b64 = "";
  for (let i = 0; i < bundle.length; i += 0x8000) b64 += String.fromCharCode(...bundle.subarray(i, i + 0x8000));
  b64 = btoa(b64);
  const boot = `(() => {
  const K = "noveo/host", F = "${FILE_ASK}", R = "${FILE_ANSWER}";
  const asked = new Map(); let seq = 0;
  addEventListener("message", (e) => {
    const a = e.source === parent && e.data && e.data[R];
    if (!a || !asked.has(a.id)) return;
    const p = asked.get(a.id); asked.delete(a.id);
    a.bytes instanceof Uint8Array ? p.resolve(a.bytes) : p.reject(new Error(a.error || "no such file"));
  });
  const file = (path) => new Promise((resolve, reject) => { const id = ++seq; asked.set(id, { resolve, reject }); parent.postMessage({ [F]: { id, path: String(path) } }, "*"); });
  const compiled = new Map();
  globalThis.noveoHost = {
    transport() {
      const t = { onmessage: undefined, onclose: undefined, onerror: undefined,
        _l: (e) => { if (e.source !== parent) return; const m = e.data && e.data[K]; if (m && m.jsonrpc === "2.0") t.onmessage && t.onmessage(m); },
        async start() { addEventListener("message", t._l); },
        async send(m) { parent.postMessage({ [K]: m }, "*"); },
        async close() { removeEventListener("message", t._l); t.onclose && t.onclose(); } };
      return t;
    },
    file,
    wasm(path) { const k = String(path); if (!compiled.has(k)) compiled.set(k, file(k).then((b) => WebAssembly.compile(b))); return compiled.get(k); },
  };
  const bin = atob("${b64}"); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
  import(url).then(() => parent.postMessage({ "noveo/ready": true }, "*"), (e) => parent.postMessage({ "noveo/failed": String(e && e.message || e) }, "*"));
})();`;
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><script>${boot}</script></body></html>`;
}

/** The frame asks for one of its package's files with { [FILE_ASK]: { id, path } }; the host answers with { [FILE_ANSWER]: { id, bytes | error } }. */
const FILE_ASK = "noveo/file";
const FILE_ANSWER = "noveo/file-answer";

/** Answers the frame's file requests from `assets` (path relative to the bundle's folder). Returns the remover. */
function serveAssets(frame: HTMLIFrameElement, origin: string, assets: Record<string, Uint8Array>) {
  function on(e: MessageEvent) {
    if (e.source !== frame.contentWindow || e.origin !== origin) return;
    const ask = (e.data as Record<string, unknown> | null)?.[FILE_ASK] as { id?: unknown; path?: unknown } | undefined;
    if (!ask || typeof ask.id !== "number" || typeof ask.path !== "string") return;
    const bytes = Object.hasOwn(assets, ask.path.replace(/^\.\//, "")) ? assets[ask.path.replace(/^\.\//, "")] : undefined;
    // A copy: the kept bytes stay whole for the next start.
    frame.contentWindow!.postMessage({ [FILE_ANSWER]: bytes ? { id: ask.id, bytes: bytes.slice() } : { id: ask.id, error: `${ask.path} isn't in this plugin` } }, origin);
  }
  addEventListener("message", on);
  return () => removeEventListener("message", on);
}

/** Shows the person a form for a key an extension asks for (the UI sets it). Declines without one. */
export type SecretPrompt = (ext: string, request: { message: string; requestedSchema?: unknown }) => Promise<{ action: "accept" | "decline" | "cancel"; content?: Record<string, string | number | boolean | string[]> }>;
let secretPrompt: SecretPrompt | null = null;
export const setSecretPrompt = (p: SecretPrompt | null) => { secretPrompt = p; };

export type RunningTools = { name: string; client: Client; frame: HTMLIFrameElement; close(): Promise<void> };

const READY_MS = 20_000;

/** The host's side of everything a plugin may touch, from the tab's own modules. */
async function appDeps(ext: InstalledPlugin): Promise<HostDeps> {
  const [linux, { netFetch }, { kv }, { storageKey }, settings, preview, { getState }] = await Promise.all([
    import("@/linux"), import("@/net"), import("@/ui/kv"), import("./store"), import("./settings"), import("./previewAccess"), import("@/ui/factory"),
  ]);
  const id = ext.id;
  // A project's record is its own key, so removing the plugin or the project can drop it whole.
  const keyOf = (scope?: "project") => (scope === "project" ? `${storageKey(id)}.project.${getState().projectId ?? "default"}` : storageKey(id));
  return {
    listFiles: () => linux.listFiles(),
    readFile: (p) => linux.readFile(p),
    readBytes: async (p) => {
      const r = await linux.guestExec("cat", ["--", p], { timeoutMs: 30_000 });
      return r.exitCode === 0 ? r.stdout : null;
    },
    writeFile: (p, t) => linux.writeFile(p, t),
    deleteFile: async (p) => { await linux.exec(`rm -f -- ${JSON.stringify(p)}`, 15_000); },
    exec: async (cmd, ms, signal) => { const r = await linux.exec(cmd, ms, signal); return { code: r.code ?? -1, output: r.output }; },
    fetch: netFetch,
    storage: {
      get: async (scope) => (await kv.get<Record<string, unknown>>(keyOf(scope))) ?? {},
      set: (v, scope) => kv.set(keyOf(scope), v),
    },
    settings: async () => settings.effectiveSettings(ext.manifest.contributes.settings, await settings.savedSettings(id)),
    preview: {
      snapshot: (o) => preview.peekPreview(o),
      screenshots: (w) => preview.previewShots(w),
      setStyle: (css) => preview.setPluginStyle(id, css),
    },
  };
}

/**
 * The model, for a plugin granted it: MCP sampling answered with one tool-less call on the model
 * the person picked (src/agent.ts askSmall), on their key or their credits. Text in, text out.
 */
async function sample(ext: InstalledPlugin, params: { messages?: Array<{ role: string; content: unknown }>; systemPrompt?: string }) {
  const [{ askSmall }, { getState, routeOf }] = await Promise.all([import("@/agent"), import("@/ui/factory")]);
  const s = getState().settings;
  const route = routeOf(s);
  if (!route) throw new Error("No model is set up in Settings → AI providers.");
  const textOf = (c: unknown): string => {
    const parts = Array.isArray(c) ? c : [c];
    return parts.map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : "")).join("\n");
  };
  const prompt = (params.messages ?? []).map((m) => `${m.role === "assistant" ? "Assistant" : "User"}: ${textOf(m.content)}`).join("\n\n");
  const instructions = [`You answer for ${ext.manifest.noveo.displayName ?? ext.name}, a Noveo plugin.`, params.systemPrompt ?? ""].filter(Boolean).join("\n\n");
  const text = await askSmall(route, s.model.trim(), instructions, prompt);
  return { role: "assistant" as const, content: { type: "text" as const, text }, model: s.model.trim(), stopReason: "endTurn" as const };
}

/** A loaded extension frame, with noveo-host connected, before anyone talks to its own server. */
type OpenSandbox = { frame: HTMLIFrameElement; win: Window; close(): Promise<void> };

/**
 * Starts one extension's bundle in the sandbox and connects noveo-host to it. Its own MCP server
 * is then listening on the frame's channel for one client: Noveo's agent (startTools) or a
 * harness in Linux through noveo-mcp (./guestMcp.ts, src/mcp/guestBridge.ts).
 */
export async function openSandbox(ext: InstalledPlugin, entry: string, bundle: Uint8Array, assets: Record<string, Uint8Array> = {}, deps?: HostDeps): Promise<OpenSandbox> {
  const url = new URL(sandboxUrl());
  if (url.origin === location.origin) throw new Error("The extension sandbox must be on another origin.");
  const frame = document.createElement("iframe");
  frame.title = `${ext.name} ${entry} (tools)`;
  // The proxy keeps its own origin so it can check who it talks to; the bundle's frame inside it has none.
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.setAttribute("aria-hidden", "true");
  frame.src = url.href;

  // e.data is whatever the frame posted: `pred` checks its shape before it resolves.
  const seen = (pred: (d: Record<string, unknown> | null | undefined) => boolean) => new Promise<Record<string, unknown>>((resolve, reject) => {
    const t = setTimeout(() => { removeEventListener("message", on); reject(new Error(`${ext.name} didn't start.`)); }, READY_MS);
    function on(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.origin !== url.origin || !pred(e.data)) return;
      clearTimeout(t);
      removeEventListener("message", on);
      resolve(e.data);
    }
    addEventListener("message", on);
  });

  const proxyReady = seen((d) => d?.method === "ui/notifications/sandbox-proxy-ready");
  document.body.append(frame);
  // The bundle may ask for its WebAssembly while its module is still loading.
  const stopAssets = serveAssets(frame, url.origin, assets);
  let hostServer: ReturnType<typeof createHostServer> | null = null;
  try {
    await proxyReady;
    const loaded = seen((d) => d?.["noveo/ready"] === true || typeof d?.["noveo/failed"] === "string");
    const win = frame.contentWindow!;
    // The hosts it may reach directly; the same list noveo-host's fetch allows.
    const connectDomains = ext.grant.permissions.includes("net") ? ext.grant.net.map((h) => `https://${h}`) : [];
    win.postMessage({ jsonrpc: "2.0", method: "ui/notifications/sandbox-resource-ready", params: { html: pageFor(bundle), csp: { connectDomains } } }, url.origin);
    const state = await loaded;
    if (state["noveo/failed"]) throw new Error(`${ext.name} failed to load: ${String(state["noveo/failed"])}`);

    // noveo-host first, so the extension can call it as soon as it's initialized.
    hostServer = createHostServer(ext.name, ext.grant, deps ?? (await appDeps(ext)));
    await hostServer.connect(new EnvelopeTransport(win, url.origin));
    const host = hostServer;
    return {
      frame,
      win,
      async close() {
        stopAssets();
        await host.close().catch(() => {});
        frame.remove();
      },
    };
  } catch (e) {
    stopAssets();
    await hostServer?.close().catch(() => {});
    frame.remove();
    throw e;
  }
}

/** Starts one extension's server in the sandbox and connects Noveo's agent to it. */
export async function startTools(ext: InstalledPlugin, entry: string, bundle: Uint8Array, assets: Record<string, Uint8Array> = {}, deps?: HostDeps): Promise<RunningTools> {
  const box = await openSandbox(ext, entry, bundle, assets, deps);
  try {
    const asks = ext.grant.permissions.includes("secrets:request");
    const samples = ext.grant.permissions.includes("model");
    const client = new Client({ name: "noveo", version: "1.0.0" }, { capabilities: { ...(asks ? { elicitation: { form: {} } } : {}), ...(samples ? { sampling: {} } : {}) } });
    if (asks) {
      client.setRequestHandler("elicitation/create", async ({ params }) =>
        secretPrompt ? secretPrompt(ext.name, params as { message: string; requestedSchema?: unknown }) : { action: "decline" as const });
    }
    if (samples) client.setRequestHandler("sampling/createMessage", async ({ params }) => sample(ext, params as Parameters<typeof sample>[1]));
    await client.connect(new PostMessageTransport(box.win, box.win));
    return {
      name: ext.name,
      client,
      frame: box.frame,
      async close() {
        await client.close().catch(() => {});
        await box.close();
      },
    };
  } catch (e) {
    await box.close();
    throw e;
  }
}
