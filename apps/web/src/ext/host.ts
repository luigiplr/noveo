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
import type { InstalledPackage } from "./store";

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
  throw new Error("Extensions aren't set up on this site yet.");
}

/**
 * The page the extension's bundle runs in. The bootstrap gives it `globalThis.noveoHost`
 * (a Transport to noveo-host), loads the bundle as a module from a blob, and says when the
 * module has finished loading, so Noveo connects only once the server is listening.
 */
function pageFor(bundle: Uint8Array): string {
  let b64 = "";
  for (let i = 0; i < bundle.length; i += 0x8000) b64 += String.fromCharCode(...bundle.subarray(i, i + 0x8000));
  b64 = btoa(b64);
  const boot = `(() => {
  const K = "noveo/host";
  globalThis.noveoHost = { transport() {
    const t = { onmessage: undefined, onclose: undefined, onerror: undefined,
      _l: (e) => { if (e.source !== parent) return; const m = e.data && e.data[K]; if (m && m.jsonrpc === "2.0") t.onmessage && t.onmessage(m); },
      async start() { addEventListener("message", t._l); },
      async send(m) { parent.postMessage({ [K]: m }, "*"); },
      async close() { removeEventListener("message", t._l); t.onclose && t.onclose(); } };
    return t;
  } };
  const bin = atob("${b64}"); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
  import(url).then(() => parent.postMessage({ "noveo/ready": true }, "*"), (e) => parent.postMessage({ "noveo/failed": String(e && e.message || e) }, "*"));
})();`;
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><script>${boot}</script></body></html>`;
}

/** Shows the person a form for a key an extension asks for (the UI sets it). Declines without one. */
export type SecretPrompt = (ext: string, request: { message: string; requestedSchema?: unknown }) => Promise<{ action: "accept" | "decline" | "cancel"; content?: Record<string, string | number | boolean | string[]> }>;
let secretPrompt: SecretPrompt | null = null;
export const setSecretPrompt = (p: SecretPrompt | null) => { secretPrompt = p; };

export type RunningExtension = { name: string; client: Client; frame: HTMLIFrameElement; close(): Promise<void> };

const READY_MS = 20_000;

/** The host's side of everything an extension may touch, from the tab's own modules. */
async function appDeps(id: string): Promise<HostDeps> {
  const [linux, { netFetch }, { kv }, { storageKey }] = await Promise.all([import("@/linux"), import("@/net"), import("@/ui/kv"), import("./store")]);
  return {
    listFiles: () => linux.listFiles(),
    readFile: (p) => linux.readFile(p),
    writeFile: (p, t) => linux.writeFile(p, t),
    deleteFile: async (p) => { await linux.exec(`rm -f -- ${JSON.stringify(p)}`, 15_000); },
    exec: async (cmd, ms, signal) => { const r = await linux.exec(cmd, ms, signal); return { code: r.code ?? -1, output: r.output }; },
    fetch: netFetch,
    storage: {
      get: async () => (await kv.get<Record<string, unknown>>(storageKey(id))) ?? {},
      set: (v) => kv.set(storageKey(id), v),
    },
  };
}

/** Starts one extension's server in the sandbox and connects to it. */
export async function startExtension(ext: InstalledPackage, entry: string, bundle: Uint8Array, deps?: HostDeps): Promise<RunningExtension> {
  const url = new URL(sandboxUrl());
  if (url.origin === location.origin) throw new Error("The extension sandbox must be on another origin.");
  const frame = document.createElement("iframe");
  frame.title = `${ext.name} ${entry} (extension)`;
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
    hostServer = createHostServer(ext.name, ext.grant, deps ?? (await appDeps(ext.id)));
    await hostServer.connect(new EnvelopeTransport(win, url.origin));

    const asks = ext.grant.permissions.includes("secrets:request");
    const client = new Client({ name: "noveo", version: "1.0.0" }, { capabilities: asks ? { elicitation: { form: {} } } : {} });
    if (asks) {
      client.setRequestHandler("elicitation/create", async ({ params }) =>
        secretPrompt ? secretPrompt(ext.name, params as { message: string; requestedSchema?: unknown }) : { action: "decline" as const });
    }
    await client.connect(new PostMessageTransport(win, win));
    const host = hostServer;
    return {
      name: ext.name,
      client,
      frame,
      async close() {
        await client.close().catch(() => {});
        await host.close().catch(() => {});
        frame.remove();
      },
    };
  } catch (e) {
    await hostServer?.close().catch(() => {});
    frame.remove();
    throw e;
  }
}
