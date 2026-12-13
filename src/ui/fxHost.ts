// The fx terminal's host: a workspace whose commands run on the in-tab Linux (cwd
// /home/user/app) and whose AGENTS.md reads come from the guest's disk, plus the stores
// fx keeps its settings, prompt history, sessions and sign-in in (this browser).
import { createFxTerminal, supportsJspi, xtermAdapter, type FxTerminal, type FxWorkspace } from "libfx/browser";
import type { Terminal } from "@xterm/xterm";
import { APP_DIR, exec, readFile } from "@/linux";
import { getState, linuxReady } from "./factory";
import { kv } from "./kv";
import type { ModelSettings } from "./settings";
import { bridgeFetch } from "./gatewayBridge";
import { viaTunnel } from "./settings";
import { tunnelFetch } from "@/net";

const HOME = "/home/user";

export const workspace: FxWorkspace = {
  info: { version: 1, root: APP_DIR, cwd: APP_DIR, home: HOME, gitAvailable: false, ephemeral: true },
  // The guest is its own sandbox: a Linux in this tab with no network and only the app on its disk.
  permission: "allow-sandboxed",
  async exec({ command, signal, timeoutMs, outputLimitBytes }) {
    await linuxReady;
    // Ctrl+C or Esc in fx aborts the signal, which kills the program in the guest.
    const r = await exec(command, timeoutMs, signal);
    let out = r.output;
    if (out.length > outputLimitBytes) out = out.slice(0, outputLimitBytes);
    return { exitCode: r.code ?? 124, stdout: out, stderr: "" };
  },
  async readFile({ path }) {
    await linuxReady;
    if (path.startsWith(APP_DIR + "/")) return readFile(path.slice(APP_DIR.length + 1));
    // Outside the app (e.g. ~/.fx/AGENTS.md): cat it in the guest.
    const r = await exec(`cat '${path.replace(/'/g, "'\\''")}' 2>/dev/null || exit 3`, 10_000);
    return r.code === 0 ? r.output : null;
  },
};

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k: string) => { try { localStorage.removeItem(k); } catch {} },
};

/** Each project keeps its own fx conversations and prompt history. */
const pid = () => getState().projectId ?? "default";

const configStore = {
  get: (id: string) => ls.get(`fx.core.config.${id}`),
  set: (id: string, value: string) => ls.set(`fx.core.config.${id}`, value),
};

const promptHistoryStore = {
  load(root: string, limit: number) {
    try { return (JSON.parse(ls.get(`fx.history.${pid()}.${root}`) ?? "[]") as string[]).slice(-limit); } catch { return []; }
  },
  append(root: string, value: string) {
    const list = promptHistoryStore.load(root, 500);
    if (list.at(-1) === value) return "duplicate" as const;
    if (value.length > 20_000) return "record_too_large" as const;
    ls.set(`fx.history.${pid()}.${root}`, JSON.stringify([...list, value].slice(-500)));
  },
  clear(root: string) { ls.del(`fx.history.${pid()}.${root}`); },
};

type Rec = { bytes: Uint8Array; revision: string; updatedAtMs: number };
const conflict = (code: string) => Object.assign(new Error(code), { code });
const sessionStore = {
  async load(id: string) {
    const r = await kv.get<Rec>(`fx.${pid()}.session.${id}`);
    return r ? { bytes: r.bytes, revision: r.revision } : null;
  },
  async commit(id: string, bytes: Uint8Array, expected: string | undefined) {
    const cur = await kv.get<Rec>(`fx.${pid()}.session.${id}`);
    if ((cur?.revision ?? undefined) !== expected) throw conflict("FX_SESSION_REVISION_CONFLICT");
    const revision = String(Number(cur?.revision ?? 0) + 1);
    await kv.set(`fx.${pid()}.session.${id}`, { bytes: new Uint8Array(bytes), revision, updatedAtMs: Date.now() } satisfies Rec);
    const ids = new Set((await kv.get<string[]>(`fx.${pid()}.sessions`)) ?? []);
    ids.add(id);
    await kv.set(`fx.${pid()}.sessions`, [...ids]);
    return { revision };
  },
  async list() {
    const ids = (await kv.get<string[]>(`fx.${pid()}.sessions`)) ?? [];
    const out: { id: string; updatedAtMs: number }[] = [];
    for (const id of ids) {
      const r = await kv.get<Rec>(`fx.${pid()}.session.${id}`);
      if (r) out.push({ id, updatedAtMs: r.updatedAtMs });
    }
    return out;
  },
  async remove(id: string) {
    await kv.del(`fx.${pid()}.session.${id}`);
    await kv.set(`fx.${pid()}.sessions`, ((await kv.get<string[]>(`fx.${pid()}.sessions`)) ?? []).filter((x) => x !== id));
  },
};

const oauthSessionStore = {
  async load() {
    const r = await kv.get<Rec>("fx.oauth");
    return r ? { bytes: r.bytes, revision: r.revision } : null;
  },
  async commit(bytes: Uint8Array, expected: string | undefined) {
    const cur = await kv.get<Rec>("fx.oauth");
    if ((cur?.revision ?? undefined) !== expected) throw conflict("FX_OAUTH_SESSION_REVISION_CONFLICT");
    const revision = String(Number(cur?.revision ?? 0) + 1);
    await kv.set("fx.oauth", { bytes: new Uint8Array(bytes), revision, updatedAtMs: Date.now() } satisfies Rec);
    return { revision };
  },
  async remove(expected: string | undefined) {
    const cur = await kv.get<Rec>("fx.oauth");
    if (!cur) return "missing" as const;
    if (expected !== undefined && cur.revision !== expected) throw conflict("FX_OAUTH_SESSION_REVISION_CONFLICT");
    await kv.del("fx.oauth");
    return true;
  },
};

// AI Gateway's CORS preflight allows only some headers (see gatewayFetch in agent.ts);
// the terminal sends libfx's tracing headers too. Keep each request's redirect: "manual".
const GATEWAY_ALLOWED = new Set(
  "content-type content-encoding authorization dpop ai-gateway-auth-method ai-gateway-protocol-version ai-model-id ai-language-model-id ai-language-model-specification-version ai-language-model-streaming ai-reporting-tags ai-reporting-user http-referer x-title x-ai-gateway-api-key x-api-key anthropic-beta anthropic-version idempotency-key x-vercel-ai-gateway-team x-vercel-gateway-extended-time x-session-id x-session-affinity accept".split(" "),
);
const terminalFetch = (net: typeof fetch): typeof fetch => (input, init) => {
  const req = new Request(input, init);
  if (!new URL(req.url).hostname.endsWith("vercel.sh")) return fetch(req);
  const headers = new Headers();
  req.headers.forEach((v, k) => GATEWAY_ALLOWED.has(k) && headers.set(k, v));
  return net(new Request(req, { headers, redirect: "manual" }));
};

export const terminalSupported = () => supportsJspi();

/** Forgets a project's terminal conversations and prompt history (when it is deleted). */
export async function clearFx(project: string) {
  for (const id of (await kv.get<string[]>(`fx.${project}.sessions`)) ?? []) await kv.del(`fx.${project}.session.${id}`);
  await kv.del(`fx.${project}.sessions`);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(`fx.history.${project}.`)) localStorage.removeItem(k);
  } catch {}
}

/** Whether the fx terminal runs on AI Gateway itself, or on another source through the bridge (gatewayBridge.ts). */
export const terminalViaBridge = (s: ModelSettings) => s.preset !== "gateway";

export async function startFx(term: Terminal, s: ModelSettings): Promise<FxTerminal> {
  const env: Record<string, string> = {};
  const bridged = terminalViaBridge(s);
  // Bridged, fx still believes it talks to AI Gateway: it needs a key to send at all, and
  // the bridge answers in place of the gateway (the placeholder never leaves the tab).
  if (bridged) env.AI_GATEWAY_API_KEY = "factory-bridge";
  else if (s.apiKey.trim()) env.AI_GATEWAY_API_KEY = s.apiKey.trim();
  if (s.model.trim() && (bridged || s.apiKey.trim())) env.FX_MODEL = s.model.trim();
  // Pick up the last conversation after a reload (sessions live in IndexedDB).
  const resume = (await sessionStore.list()).length > 0;
  const fx = await createFxTerminal({
    terminal: xtermAdapter(term),
    env,
    ...(resume ? { args: ["--resume", "last"] } : {}),
    workspace,
    fetch: bridged ? bridgeFetch(s) : terminalFetch(viaTunnel(s) ? tunnelFetch : (i, n) => fetch(i, n)),
    configStore,
    promptHistoryStore,
    sessionStore,
    oauthSessionStore,
    openUrl(url: string) {
      const w = window.open(url, "_blank");
      if (w) w.opener = null;
      return w !== null;
    },
    onEvent(e) {
      if (/error/.test(e.type)) console.warn("[fx terminal]", e);
    },
  });
  return fx;
}
