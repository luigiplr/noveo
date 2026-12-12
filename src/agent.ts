// The agent: fx's engine on WebAssembly in this tab (libfx/browser). Its tools act
// on the pod's disk and shell, so everything it does happens in the browser; only
// the model requests go out, straight to AI Gateway.
import { createFxAgent, supportsJspi } from "libfx/browser";
import type { FxAgent, FxSession } from "libfx/browser";
import { exec, listFiles, readFile, writeFile } from "./pod";
import { mirror } from "./runner";
import type { BrowserInput, BrowserResult } from "./pilot";

/** Writes to the pod (the source of truth) and to the turbo runner, when there is one. */
async function save(path: string, content: string) {
  await writeFile(path, content);
  await mirror({ [path.replace(/^\/+/, "").replace(/^home\/user\/app\//, "")]: content });
}

export type AgentUi = {
  text(delta: string): void;
  toolStart(id: string, name: string, input: unknown): void;
  toolEnd(id: string, name: string, isError: boolean, content?: string): void;
  changed(path: string): void;
  /** Rebuilds the side panel now and reports what happened. */
  check(path?: string): Promise<string>;
  /** Looks at or acts on the panel like a user, with the agent's visible cursor. */
  browser(input: BrowserInput): Promise<BrowserResult>;
};

const COMMON = `Environment
- Project: /home/user/app, Next.js 16 App Router, React 19, JavaScript (.jsx). Tool paths are relative to it.
- Files live on a Linux pod in the user's browser tab. \`run\` gives you bash, Node 22, git and curl there, but it is slow: use it only when you need it.
- Style with app/globals.css or *.module.css (Tailwind is not set up). Leave next.config.mjs alone.`;

const LOOP = `Loop
1. Get a first visible version on screen fast (write_file whole files; edit_file for small changes to a file you have read).
2. After changes, call check_preview (pass path for another route). Fix every build or runtime error it reports.
3. Once it builds, look and try it: browser screenshot, then click/type through the main flow. The user watches your cursor, so act like a careful user. Fix what you see.
4. Refine: clear hierarchy, spacing and type, real states (empty, hover, focus, error).
Finish with one or two sentences on what you built and what you tried. No code in chat.`;

/** The panel runs real next dev --turbopack: the whole of Next.js is available. */
const FULL = `You build a Next.js app for the person in this chat. The side panel runs it with real \`next dev --turbopack\` and hot-reloads each file you write within a second.

${COMMON}
- Everything Next.js offers works: server components (async too), client components ("use client"), server actions, route handlers (app/**/route.js), metadata, loading.jsx and error.jsx, next/image, next/font.
- npm packages: add them to package.json "dependencies" with edit_file; the panel installs them by itself. Keep them few and pure JavaScript.

${LOOP}`;

/** The panel bundles the app in the tab (no runner): client rendering only. */
const INSTANT = `You build a Next.js app for the person in this chat. The side panel renders it in the browser and rebuilds about 0.2 s after each file you write.

${COMMON}
- In the panel every page and layout runs as a client component. Routes come from app/**/page.jsx (with [param] segments and nested layouts); next/link, next/navigation, next/image, next/font and next/dynamic work.
- Not available here: async server components, server actions, route handlers, Node APIs. Fetch data in the browser and keep state in React or localStorage. No new npm packages unless asked.

${LOOP}`;

// libfx 0.0.20 sends tracing headers (x-ai-trace-id, x-ai-trace-kind, ...) that AI
// Gateway's CORS preflight does not allow (2026-12-12), so a browser blocks every
// model call. Send only the headers the gateway's preflight allows, and keep the
// request otherwise as libfx made it, redirect: "manual" included.
const GATEWAY_CORS_HEADERS = new Set(
  "content-type content-encoding authorization dpop ai-gateway-auth-method ai-gateway-protocol-version ai-model-id ai-language-model-id ai-language-model-specification-version ai-language-model-streaming ai-reporting-tags ai-reporting-user http-referer x-title x-ai-gateway-api-key x-api-key anthropic-beta anthropic-version idempotency-key x-vercel-ai-gateway-team x-vercel-gateway-extended-time x-session-id x-session-affinity accept".split(" "),
);
const gatewayFetch: typeof fetch = (input, init) => {
  const req = new Request(input, init);
  const headers = new Headers();
  const dropped: string[] = [];
  req.headers.forEach((v, k) => (GATEWAY_CORS_HEADERS.has(k) ? headers.set(k, v) : dropped.push(k)));
  if (dropped.length) console.debug("[factory] dropped headers the gateway's CORS does not allow:", dropped.join(", "));
  return fetch(new Request(req, { headers, redirect: "manual" }));
};

export function canRunAgent() {
  return supportsJspi();
}

/** Where model calls go: AI Gateway with a key, or Tailscale Aperture through the dev server's /aperture proxy. */
export type ModelRoute = { kind: "gateway"; apiKey: string } | { kind: "aperture" };

const APERTURE_DEFAULTS = { contextWindow: 200_000, maxOutputTokens: 32_000, supportsToolUse: true, supportsVision: true };

// libfx sends nothing of a tool's images to an OpenAI-compatible provider (a Chat
// Completions tool message carries text only). So a screenshot's tool text carries a
// marker, and this fetch adds the image itself as a user message right after that tool
// result. Only the newest two are sent, to keep each request small.
const screenshots = new Map<string, string>(); // marker id -> data URL
let shotSeq = 0;
export function rememberScreenshot(png: string): string {
  const id = `shot-${++shotSeq}`;
  screenshots.set(id, png);
  if (screenshots.size > 6) screenshots.delete(screenshots.keys().next().value!);
  return `[${id}]`;
}

const apertureFetch: typeof fetch = async (input, init) => {
  const req = new Request(input, init);
  if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) return fetch(req);
  const body = JSON.parse(await req.text());
  const msgs: any[] = body.messages ?? [];
  const found: Array<{ after: number; id: string }> = [];
  msgs.forEach((m, i) => {
    if (m.role !== "tool") return;
    const text = typeof m.content === "string" ? m.content : JSON.stringify(m.content);
    for (const [, id] of text.matchAll(/\[(shot-\d+)\]/g)) if (screenshots.has(id)) found.push({ after: i, id });
  });
  const keep = new Set(found.slice(-2).map((f) => f.id));
  // Insert after each block of consecutive tool messages, from the end so indexes hold.
  const byBlock = new Map<number, string[]>();
  for (const f of found) {
    if (!keep.has(f.id)) continue;
    let end = f.after;
    while (msgs[end + 1]?.role === "tool") end++;
    byBlock.set(end, [...(byBlock.get(end) ?? []), f.id]);
  }
  for (const end of [...byBlock.keys()].sort((a, b) => b - a)) {
    const ids = byBlock.get(end)!;
    msgs.splice(end + 1, 0, {
      role: "user",
      content: [
        { type: "text", text: `The browser tool's screenshot${ids.length > 1 ? "s" : ""} ${ids.map((i) => `[${i}]`).join(" ")}:` },
        ...ids.map((i) => ({ type: "image_url", image_url: { url: screenshots.get(i)! } })),
      ],
    });
  }
  return fetch(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(body), signal: req.signal, redirect: "manual" });
};

function providerOptions(route: ModelRoute) {
  if (route.kind === "gateway") return { apiKey: route.apiKey, fetch: gatewayFetch };
  return {
    // libfx takes HTTPS, or HTTP on localhost: the dev server's same-origin proxy is the latter.
    provider: { name: "aperture", baseUrl: `${location.origin}/aperture/v1`, modelDefaults: APERTURE_DEFAULTS },
    fetch: apertureFetch,
  };
}

/** The model ids Aperture serves, from its OpenAI-compatible /v1/models. */
export async function apertureModels(): Promise<string[]> {
  const r = await fetch("/aperture/v1/models");
  if (!r.ok) throw new Error(`Aperture /v1/models answered ${r.status}`);
  const body = await r.json();
  return (body.data ?? []).map((m: { id: string }) => m.id).sort();
}

export function makeAgent(route: ModelRoute, model: string, ui: AgentUi, full: boolean): { agent: FxAgent; session: () => FxSession } {
  const agent = createFxAgent({
    ...providerOptions(route),
    model,
    instructions: full ? FULL : INSTANT,
    tools: [
      {
        name: "list_files",
        description: "Lists the app's files (without node_modules and .next).",
        idempotent: true,
        inputSchema: { type: "object", properties: {} },
        async execute() {
          return (await listFiles()).join("\n");
        },
      },
      {
        name: "read_file",
        description: "Reads a file. Paths are relative to /home/user/app.",
        idempotent: true,
        inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
        async execute({ path }: { path: string }) {
          const text = await readFile(path);
          if (text === null) throw new Error(`${path} does not exist`);
          return text;
        },
      },
      {
        name: "write_file",
        description: "Creates or replaces a file with the full content given. Paths are relative to /home/user/app.",
        idempotent: true,
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" }, content: { type: "string" } },
          required: ["path", "content"],
        },
        async execute({ path, content }: { path: string; content: string }) {
          await save(path, content);
          ui.changed(path);
          return `wrote ${path} (${content.length} chars)`;
        },
      },
      {
        name: "edit_file",
        description: "Replaces one exact occurrence of old_text with new_text in a file.",
        idempotent: false,
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } },
          required: ["path", "old_text", "new_text"],
        },
        async execute({ path, old_text, new_text }: { path: string; old_text: string; new_text: string }) {
          const text = await readFile(path);
          if (text === null) throw new Error(`${path} does not exist`);
          const at = text.indexOf(old_text);
          if (at < 0) throw new Error("old_text was not found; read the file again");
          if (text.indexOf(old_text, at + 1) >= 0) throw new Error("old_text occurs more than once; include more context");
          await save(path, text.slice(0, at) + new_text + text.slice(at + old_text.length));
          ui.changed(path);
          return `edited ${path}`;
        },
      },
      {
        name: "check_preview",
        description: "Rebuilds the side panel and returns build errors, runtime errors, and the text the page rendered. `path` (e.g. \"/\" or \"/about\") opens that route; without it, the route the user is on.",
        idempotent: true,
        inputSchema: { type: "object", properties: { path: { type: "string" } } },
        execute: ({ path }: { path?: string }) => ui.check(path),
      },
      {
        name: "browser",
        description: "Use the app in the side panel like a person, with your cursor visible to the user. screenshot: an image of the page plus its interactive elements and their x,y. click/hover/type: target is a CSS selector, an element's visible text or label, or \"x,y\". type also takes text; press takes key (Enter, Escape, Tab); scroll takes y (pixels, negative is up); goto takes path.",
        idempotent: false,
        inputSchema: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["screenshot", "click", "type", "press", "scroll", "hover", "goto"] },
            target: { type: "string" },
            text: { type: "string" },
            key: { type: "string" },
            y: { type: "number" },
            path: { type: "string" },
          },
          required: ["action"],
        },
        execute: (input: BrowserInput) => ui.browser(input),
      },
      {
        name: "run",
        description: "Runs a bash command in /home/user/app inside the pod (Linux, Node 22, npm, git, curl) and returns its output (60 s limit).",
        idempotent: false,
        inputSchema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
        async execute({ command }: { command: string }) {
          const r = await exec(command, 60_000);
          return r.code === null ? `${r.output}\n[still running after 60 s; left in the background]` : `${r.output}\n[exit ${r.code}]`;
        },
      },
    ],
  });

  let current: FxSession | undefined;
  return {
    agent,
    session: () => (current ??= agent.session()),
  };
}

export async function runTurn(session: FxSession, prompt: string, ui: AgentUi, signal?: AbortSignal) {
  const turn = session.prompt(prompt, { signal });
  for await (const ev of turn as AsyncIterable<any>) {
    if (ev.type === "text_delta") ui.text(ev.delta);
    else if (ev.type === "tool_start") ui.toolStart(ev.id, ev.name, ev.input ?? ev.inputPreview);
    else if (ev.type === "tool_end") ui.toolEnd(ev.id, ev.name, ev.isError, ev.content);
  }
  return turn.result;
}
