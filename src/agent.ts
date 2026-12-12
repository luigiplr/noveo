// The agent: fx's engine on WebAssembly in this tab (libfx/browser). Its tools act
// on the pod's disk and shell, so everything it does happens in the browser; only
// the model requests go out, straight to AI Gateway.
import { createFxAgent, supportsJspi } from "libfx/browser";
import type { FxAgent, FxSession } from "libfx/browser";
import { exec, listFiles, readFile, writeFile } from "./pod";

export type AgentUi = {
  text(delta: string): void;
  toolStart(id: string, name: string, input: unknown): void;
  toolEnd(id: string, name: string, isError: boolean, content?: string): void;
  changed(path: string): void;
  /** Rebuilds the side panel now and reports what happened. */
  check(path?: string): Promise<string>;
};

const INSTRUCTIONS = `You build small Next.js apps for the person you are talking to. The app is open next to this chat and rebuilds within a second of every file you write, so they watch it come to life.

The app lives in /home/user/app: a Next.js 16 App Router project in JavaScript (.jsx), on a Linux pod in the user's browser. Read AGENTS.md there first.

The side panel renders it in the browser: every page and layout runs as a client component (as if each file said "use client"), next/link, next/navigation, next/image and next/font work, and app/<segment>/page.jsx routes (with [param] segments and nested layouts) work. So:
- No async server components, server actions, route handlers (route.js), "server-only", or Node APIs (fs, process) in app code. Fetch data in the browser (useEffect) and keep state in React or localStorage.
- Plain CSS: app/globals.css or CSS modules (*.module.css). No Tailwind, and prefer no new dependencies (a new one would need run: npm install, which is slow here).
- Leave next.config.mjs and package.json alone unless asked.

How to work:
- Get something on screen in your first write, then refine in small visible steps. Make it look designed: spacing, type scale, color, states.
- write_file for whole files; edit_file for small changes to a file you have read.
- After each change, call check_preview: it returns build errors, runtime errors and the text the page rendered. Fix anything it reports before you finish.
- Finish with one or two sentences on what you built. No code dumps in chat.`;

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

function providerOptions(route: ModelRoute) {
  if (route.kind === "gateway") return { apiKey: route.apiKey, fetch: gatewayFetch };
  return {
    // libfx takes HTTPS, or HTTP on localhost: the dev server's same-origin proxy is the latter.
    provider: { name: "aperture", baseUrl: `${location.origin}/aperture/v1`, modelDefaults: APERTURE_DEFAULTS },
  };
}

/** The model ids Aperture serves, from its OpenAI-compatible /v1/models. */
export async function apertureModels(): Promise<string[]> {
  const r = await fetch("/aperture/v1/models");
  if (!r.ok) throw new Error(`Aperture /v1/models answered ${r.status}`);
  const body = await r.json();
  return (body.data ?? []).map((m: { id: string }) => m.id).sort();
}

export function makeAgent(route: ModelRoute, model: string, ui: AgentUi): { agent: FxAgent; session: () => FxSession } {
  const agent = createFxAgent({
    ...providerOptions(route),
    model,
    instructions: INSTRUCTIONS,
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
          await writeFile(path, content);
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
          await writeFile(path, text.slice(0, at) + new_text + text.slice(at + old_text.length));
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
