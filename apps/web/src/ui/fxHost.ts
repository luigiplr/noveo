// The fx terminal's host: a workspace whose commands run on the in-tab Linux (cwd
// /home/user/app) and whose AGENTS.md reads come from the guest's disk, plus the stores
// fx keeps its settings, prompt history, sessions and sign-in in (this browser).
import { createFxTerminal, supportsJspi, xtermAdapter, type FxTerminal, type FxTerminalAdapter, type FxWorkspace } from "libfx/browser";
import type { Terminal } from "@xterm/xterm";
import { APP_DIR, exec, readFile } from "@/linux";
import { LOGS, refreshLogs } from "./guestLogs";
import { isDevCommand, runDevCommand } from "./devCommand";
import { BROWSER_GUIDE, isBrowserCommand, runBrowserCommand } from "./fxBrowser";
import { isPageCommand, runPageCommand } from "./fxCommands";
import { getState, linuxReady } from "./factory";
import { kv } from "./kv";
import type { ModelSettings } from "./settings";
import { bridgeFetch } from "./gatewayBridge";
import { relayFirstFetch, sourceFetch } from "@/net";
import { followSession, forgetSession, resumeId } from "./fxConversation";

const HOME = "/home/user";


const workspace: FxWorkspace = {
  info: { version: 1, root: APP_DIR, cwd: APP_DIR, home: HOME, gitAvailable: false, ephemeral: true },
  // The guest is its own sandbox: a Linux in this tab with no network and only the app on its disk.
  permission: "allow-sandboxed",
  async exec({ command, signal, timeoutMs, outputLimitBytes }) {
    await linuxReady;
    // The Linux tab's shells and the boot log live in the page: a command that reads them gets fresh copies first.
    await refreshLogs(command);
    if (isDevCommand(command)) { const d = await runDevCommand(); return { exitCode: d.code, stdout: d.output, stderr: "" }; }
    // The preview's tools, answered here in the page (fxBrowser.ts).
    if (isBrowserCommand(command)) { const b = await runBrowserCommand(command); return { exitCode: b.code, stdout: b.output.slice(0, outputLimitBytes), stderr: "" }; }
    // Its checklist and integrations, the same way (fxCommands.ts).
    if (isPageCommand(command)) { const p = await runPageCommand(command, signal); return { exitCode: p.code, stdout: p.output.slice(0, outputLimitBytes), stderr: "" }; }
    // Ctrl+C or Esc in fx aborts the signal, which kills the program in the guest.
    const r = await exec(command, timeoutMs, signal);
    let out = r.output;
    if (out.length > outputLimitBytes) out = out.slice(0, outputLimitBytes);
    return { exitCode: r.code ?? 124, stdout: out, stderr: "" };
  },
  async readFile({ path }) {
    await linuxReady;
    if (path.startsWith(LOGS)) await refreshLogs(path);
    else if (path.startsWith(APP_DIR + "/")) return readFile(path.slice(APP_DIR.length + 1));
    // Outside the app: cat it in the guest.
    const r = await exec(`cat '${path.replace(/'/g, "'\\''")}' 2>/dev/null || exit 3`, 10_000);
    // fx's global instructions: whatever the disk has, then how to drive the preview.
    if (path === `${HOME}/.fx/AGENTS.md`) return `${r.code === 0 ? r.output : ""}${BROWSER_GUIDE}`;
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

/** Each session fx saves (a turn starting, a step, a turn done), for the Chat to pick up (fxSync.ts). */
const commitListeners = new Set<(project: string, id: string, bytes: Uint8Array) => void>();
export function onSessionCommit(l: (project: string, id: string, bytes: Uint8Array) => void) {
  commitListeners.add(l);
  return () => { commitListeners.delete(l); };
}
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
    const project = pid();
    // The session fx saved last is the project's conversation (fxConversation.ts).
    await followSession(project, id);
    for (const l of commitListeners) { try { l(project, id, bytes); } catch (e) { console.warn("[fx terminal] session listener", e); } }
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
    await forgetSession(pid(), id);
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

/** OpenAI's hosts through the paired Relay (they refuse web pages); the rest as usual. */
const openaiFetch: typeof fetch = (input, init) => {
  const req = new Request(input, init);
  const host = new URL(req.url).hostname;
  return /(^|\.)(openai\.com|chatgpt\.com)$/.test(host) ? relayFirstFetch(req) : fetch(req);
};

/** Forgets a project's terminal conversations and prompt history (when it is deleted). */
export async function clearFx(project: string) {
  for (const id of (await kv.get<string[]>(`fx.${project}.sessions`)) ?? []) await kv.del(`fx.${project}.session.${id}`);
  await kv.del(`fx.${project}.sessions`);
  await kv.del(`fx.${project}.current`);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(`fx.history.${project}.`)) localStorage.removeItem(k);
  } catch {}
}

/** Whether the fx terminal runs on AI Gateway itself, or on another source through the bridge (gatewayBridge.ts). */
const terminalViaBridge = (s: ModelSettings) => s.preset !== "gateway" && s.preset !== "chatgpt" && s.preset !== "oauth-openai";

/** The commands the factory takes from the terminal instead of fx. */
export type TerminalCommand = "/login" | "/logout" | "/new" | "/clear";
/**
 * The terminal's input, with some commands handled by the factory instead of fx: `/login` and
 * `/logout` open Settings (the model source is chosen there), `/new` makes a new project and
 * `/clear` resets this one (after asking), as in the Chat. When the line typed so far is exactly
 * one of `commands` and Enter comes, the Enter is swallowed, the line erased, and `onCommand` runs.
 */
function withCommands(base: FxTerminalAdapter, onCommand: (cmd: TerminalCommand) => void, commands: readonly TerminalCommand[]): FxTerminalAdapter {
  let line = "";
  let known = true; // false once cursor keys or a paste make the line unknowable, until the next Enter
  const filter = (cb: (d: string | Uint8Array) => void) => (d: string | Uint8Array) => {
    if (typeof d !== "string") return cb(d);
    if (d === "\r") {
      // fx completes a command from its first letters ("/lo" Enter runs /login), so a prefix of ours counts too.
      const typed = line.trim();
      const cmd = (commands as readonly string[]).includes(typed) ? typed : typed.length > 3 ? commands.find((c) => c.startsWith(typed)) : undefined;
      if (known && cmd) {
        cb("\x7f".repeat(line.length));
        line = "";
        onCommand(cmd as TerminalCommand);
        return;
      }
      line = "";
      known = true;
      return cb(d);
    }
    if (d === "\x7f") line = line.slice(0, -1);
    else if (/^[^\x00-\x1f\x7f]+$/.test(d)) line += d;
    // The terminal's own replies to fx's queries (cursor position, device attributes, colours,
    // colour scheme) come through here too; they change nothing the user typed.
    else if (/^\x1b(\[[?>]?[\d;]*[Rcn]|\][^]*)$/.test(d)) {}
    else { known = false; if (d.includes("\r")) { line = ""; known = true; } }
    cb(d);
  };
  return {
    write: (b) => base.write(b),
    onData: (cb) => base.onData(filter(cb)),
    onKeyData: base.onKeyData ? (cb) => base.onKeyData!(cb) : undefined,
    onResize: (cb) => base.onResize(cb),
    get cols() { return base.cols; },
    get rows() { return base.rows; },
    drain: base.drain ? () => base.drain!() : undefined,
  };
}

/**
 * fx's own sign-in is Vercel's (AI Gateway). Here the model source is chosen in Settings, so
 * however fx gets to its sign-in (its menu, a completion we didn't see), its Vercel requests are
 * refused with a line saying where to sign in, and Settings opens.
 */
function noVercelSignIn(next: typeof fetch, openSettings: () => void): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (/(^|\.)vercel\.com$/.test(url.hostname) && /^\/(login|registration|oauth)\b|\/oauth\//.test(url.pathname)) {
      openSettings();
      return Promise.resolve(new Response(JSON.stringify({ error: "sign_in_in_settings", error_description: "Noveo signs in to your model in Settings, which is open now." }), { status: 403, headers: { "content-type": "application/json" } }));
    }
    return next(input, init);
  };
}

export async function startFx(term: Terminal, s: ModelSettings, onCommand?: (cmd: TerminalCommand) => void): Promise<FxTerminal> {
  const env: Record<string, string> = {};
  const bridged = terminalViaBridge(s);
  // Bridged, fx still believes it talks to AI Gateway: it needs a key to send at all, and
  // the bridge answers in place of the gateway (the placeholder never leaves the tab).
  // ChatGPT: fx's own Codex provider, signed in with fx's /login; its requests (auth.openai.com,
  // chatgpt.com) go through the tunnel, since OpenAI refuses requests from web pages.
  const codex = s.preset === "chatgpt" || s.preset === "oauth-openai";
  if (codex) env.FX_PROVIDER = "codex";
  if (bridged) {
    env.AI_GATEWAY_API_KEY = "factory-bridge";
    // The model source is set in Settings: fx's own sign-in and provider screens have nothing to do.
    env.FX_TEST_SKIP_ONBOARDING = "1";
  }
  else if (s.apiKey.trim()) env.AI_GATEWAY_API_KEY = s.apiKey.trim();
  if (s.model.trim() && (bridged || codex || s.apiKey.trim())) env.FX_MODEL = s.model.trim();
  // The project's conversation (fxConversation.ts), when there is one.
  const shared = await resumeId(pid());
  const fx = await createFxTerminal({
    // ChatGPT keeps fx's own /login (it signs fx in to Codex); every other source is chosen in Settings.
    terminal: onCommand ? withCommands(xtermAdapter(term), onCommand, codex ? ["/new", "/clear"] : ["/login", "/logout", "/new", "/clear"]) : xtermAdapter(term),
    env,
    ...(shared ? { args: ["--resume", shared] } : {}),
    workspace,
    fetch: codex ? openaiFetch : noVercelSignIn(bridged ? bridgeFetch(s) : terminalFetch(sourceFetch(s)), () => onCommand?.("/login")),
    configStore,
    promptHistoryStore,
    sessionStore,
    oauthSessionStore,
    openUrl(url: string) {
      // Vercel's sign-in page: Settings instead (noVercelSignIn above).
      if (!codex && /^https:\/\/([\w-]+\.)?vercel\.com\//.test(url)) { onCommand?.("/login"); return true; }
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
