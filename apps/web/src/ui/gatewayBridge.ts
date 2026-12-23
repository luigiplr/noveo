// The fx terminal speaks only AI Gateway's protocol (POST {gateway}/v4/ai/language-model:
// AI SDK LanguageModelV4 call options in, an event stream of V4 stream parts out). Its
// WASI build reads no ~/.fx/settings.json, so it can't define a custom connection. This
// fetch answers those calls from any OpenAI Chat Completions server instead, so the
// terminal runs on the same model source as Chat. The model catalog still comes from
// AI Gateway (public, CORS-allowed); fx's usage and credit calls get neutral answers.
import { ANTHROPIC_BROWSER, headerRecord, type ModelSettings } from "./settings";
import { sourceFetch } from "@/net";
import { anthropicMessagesFetch } from "./oauth/anthropicMessages";
import { oauthOf } from "./oauth";
import { listModels } from "./modelList";
import { latestModels, modelLabel } from "./modelNames";
import { getCatalogue } from "./catalogue";
import { newestFirst } from "./modelCatalogue";

// oxlint-disable-next-line typescript/no-explicit-any -- untrusted wire JSON in two protocols, read defensively (?., String(), typeof) where used
type Json = Record<string, any>;
const enc = new TextEncoder();
const dec = new TextDecoder();

const debug = (() => { try { return localStorage.getItem("factory.debugBridge") === "1"; } catch { return false; } })();
const sse = (part: Json) => {
  if (debug) console.debug("[bridge] ->", JSON.stringify(part).slice(0, 300));
  return enc.encode(`data: ${JSON.stringify(part)}\n\n`);
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fileUrl(part: Json): string | null {
  const d = part.data;
  const media = part.mediaType ?? part.mimeType ?? "application/octet-stream";
  if (typeof d === "string") return d.startsWith("data:") || /^https?:/.test(d) ? d : `data:${media};base64,${d}`;
  if (d?.type === "data" && typeof d.data === "string") return `data:${media};base64,${d.data}`;
  if (d?.type === "url") return String(d.url);
  if (typeof part.url === "string") return part.url;
  return null;
}

function toolOutputText(output: Json | undefined): { text: string; images: string[] } {
  if (!output) return { text: "", images: [] };
  switch (output.type) {
    case "text":
    case "error-text":
      return { text: String(output.value ?? ""), images: [] };
    case "json":
    case "error-json":
      return { text: JSON.stringify(output.value), images: [] };
    case "execution-denied":
      return { text: `Denied${output.reason ? `: ${output.reason}` : ""}`, images: [] };
    case "content": {
      const texts: string[] = [], images: string[] = [];
      for (const p of output.value ?? []) {
        if (p.type === "text") texts.push(p.text);
        else if ((p.type === "file" || p.type === "image-data" || p.type === "media") && String(p.mediaType ?? "").startsWith("image/")) {
          const url = fileUrl(p);
          if (url) images.push(url);
        }
      }
      return { text: texts.join("\n"), images };
    }
    default:
      return { text: JSON.stringify(output), images: [] };
  }
}

/** LanguageModelV4 call options to an OpenAI Chat Completions request body. */
function toChatCompletions(opts: Json, model: string): Json {
  const messages: Json[] = [];
  for (const m of opts.prompt ?? []) {
    if (m.role === "system") messages.push({ role: "system", content: m.content });
    else if (m.role === "user") {
      const parts = (m.content ?? []).flatMap((p: Json) => {
        if (p.type === "text") return [{ type: "text", text: p.text }];
        if (p.type === "file" && String(p.mediaType ?? "").startsWith("image/")) {
          const url = fileUrl(p);
          return url ? [{ type: "image_url", image_url: { url } }] : [];
        }
        if (p.type === "file" && String(p.mediaType ?? "").startsWith("text/") && typeof p.data === "string")
          return [{ type: "text", text: atob(p.data) }];
        return [];
      });
      messages.push({ role: "user", content: parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts });
    } else if (m.role === "assistant") {
      const text = (m.content ?? []).filter((p: Json) => p.type === "text").map((p: Json) => p.text).join("");
      const calls = (m.content ?? []).filter((p: Json) => p.type === "tool-call").map((p: Json) => ({
        id: p.toolCallId,
        type: "function",
        function: { name: p.toolName, arguments: typeof p.input === "string" ? p.input : JSON.stringify(p.input ?? {}) },
      }));
      messages.push({ role: "assistant", content: text || (calls.length ? null : ""), ...(calls.length ? { tool_calls: calls } : {}) });
    } else if (m.role === "tool") {
      const images: string[] = [];
      for (const p of m.content ?? []) {
        if (p.type !== "tool-result") continue;
        const out = toolOutputText(p.output);
        images.push(...out.images);
        messages.push({ role: "tool", tool_call_id: p.toolCallId, content: out.text || "(no output)" });
      }
      // A Chat Completions tool message carries text only: the images follow as a user message.
      if (images.length)
        messages.push({ role: "user", content: [{ type: "text", text: "Images from the tool results above:" }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))] });
    }
  }
  const tools = (opts.tools ?? [])
    .filter((t: Json) => t.type === "function")
    .map((t: Json) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: "object" } } }));
  const choice = opts.toolChoice;
  const body: Json = {
    model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    ...(tools.length ? { tools } : {}),
    ...(tools.length && choice
      ? { tool_choice: choice.type === "tool" ? { type: "function", function: { name: choice.toolName } } : choice.type }
      : {}),
    ...(opts.maxOutputTokens ? { max_tokens: opts.maxOutputTokens } : {}),
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    ...(opts.topP !== undefined ? { top_p: opts.topP } : {}),
    ...(opts.stopSequences?.length ? { stop: opts.stopSequences } : {}),
  };
  return body;
}

const FINISH: Record<string, string> = { stop: "stop", length: "length", tool_calls: "tool-calls", function_call: "tool-calls", content_filter: "content-filter" };

/** An OpenAI Chat Completions event stream to V4 stream parts, as an event stream. */
function toV4Stream(upstream: ReadableStream<Uint8Array>, model: string): ReadableStream<Uint8Array> {
  const reader = upstream.getReader();
  let buf = "";
  let textOpen = false, reasoningOpen = false, metaSent = false;
  let finish: string | null = null;
  let usage: Json | null = null;
  const tools = new Map<number, { id: string; name: string; args: string; started: boolean }>();
  let sent = 0, closed = false;

  async function step(ctl: ReadableStreamDefaultController<Uint8Array>) {
    const c = { enqueue: (b: Uint8Array) => { sent++; ctl.enqueue(b); }, close: () => { closed = true; ctl.close(); } };
    {
      const { value, done } = await reader.read();
      if (done) {
        if (textOpen) c.enqueue(sse({ type: "text-end", id: "text-0" }));
        if (reasoningOpen) c.enqueue(sse({ type: "reasoning-end", id: "reasoning-0" }));
        for (const t of tools.values()) {
          if (!t.started) c.enqueue(sse({ type: "tool-input-start", id: t.id, toolName: t.name }));
          c.enqueue(sse({ type: "tool-input-end", id: t.id }));
          c.enqueue(sse({ type: "tool-call", toolCallId: t.id, toolName: t.name, input: t.args || "{}" }));
        }
        const unified = FINISH[finish ?? ""] ?? (tools.size ? "tool-calls" : finish ? "other" : "stop");
        const cached = usage?.prompt_tokens_details?.cached_tokens;
        c.enqueue(sse({
          type: "finish",
          finishReason: { unified, raw: finish ?? undefined },
          usage: {
            inputTokens: { total: usage?.prompt_tokens, noCache: cached !== undefined && usage ? usage.prompt_tokens - cached : undefined, cacheRead: cached, cacheWrite: undefined },
            outputTokens: { total: usage?.completion_tokens, text: undefined, reasoning: usage?.completion_tokens_details?.reasoning_tokens },
          },
        }));
        c.close();
        return;
      }
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let chunk: Json;
        try { chunk = JSON.parse(data); } catch { continue; }
        if (chunk.error) { c.enqueue(sse({ type: "error", error: chunk.error })); continue; }
        if (!metaSent && chunk.id) {
          metaSent = true;
          c.enqueue(sse({ type: "response-metadata", id: chunk.id, modelId: chunk.model ?? model }));
        }
        if (chunk.usage) usage = chunk.usage;
        for (const choice of chunk.choices ?? []) {
          const d = choice.delta ?? {};
          const reasoning = d.reasoning_content ?? d.reasoning;
          if (typeof reasoning === "string" && reasoning) {
            if (!reasoningOpen) { reasoningOpen = true; c.enqueue(sse({ type: "reasoning-start", id: "reasoning-0" })); }
            c.enqueue(sse({ type: "reasoning-delta", id: "reasoning-0", delta: reasoning }));
          }
          if (typeof d.content === "string" && d.content) {
            if (reasoningOpen) { reasoningOpen = false; c.enqueue(sse({ type: "reasoning-end", id: "reasoning-0" })); }
            if (!textOpen) { textOpen = true; c.enqueue(sse({ type: "text-start", id: "text-0" })); }
            c.enqueue(sse({ type: "text-delta", id: "text-0", delta: d.content }));
          }
          for (const tc of d.tool_calls ?? []) {
            const i = tc.index ?? 0;
            let t = tools.get(i);
            if (!t) tools.set(i, (t = { id: tc.id ?? `call-${i}-${Date.now()}`, name: "", args: "", started: false }));
            if (tc.id) t.id = t.started ? t.id : tc.id;
            if (tc.function?.name) t.name += tc.function.name;
            if (!t.started && t.name) { t.started = true; c.enqueue(sse({ type: "tool-input-start", id: t.id, toolName: t.name })); }
            if (tc.function?.arguments) {
              t.args += tc.function.arguments;
              if (t.started) c.enqueue(sse({ type: "tool-input-delta", id: t.id, delta: tc.function.arguments }));
            }
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        }
      }
    }
  }
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(sse({ type: "stream-start", warnings: [] }));
    },
    // A pull that enqueues nothing is not called again while fx already waits on a read
    // (the stream would hang), so read on until a part goes out or the stream ends.
    async pull(c) {
      try {
        const before = sent;
        while (sent === before && !closed) await step(c);
      } catch (e) {
        if (debug) console.debug("[bridge] stream failed:", String(e));
        c.error(e);
      }
    },
    cancel(reason) {
      if (debug) console.debug("[bridge] stream cancelled by fx:", String(reason));
      void reader.cancel(reason);
    },
  });
}

/** The terminal's fetch when its model source is an OpenAI-compatible server. */
export function bridgeFetch(s: ModelSettings): typeof fetch {
  const base = s.baseUrl.replace(/\/+$/, "");
  const signIn = oauthOf(s.preset);
  const extra = { ...headerRecord(s), ...(s.preset === "anthropic" ? ANTHROPIC_BROWSER : {}), ...signIn?.headers() };
  const authorized = async () => ({
    ...extra,
    ...(signIn ? { authorization: `Bearer ${await signIn.token()}` } : s.apiKey.trim() ? { authorization: `Bearer ${s.apiKey.trim()}` } : {}),
  });
  // The model calls go the way Settings says: relay-only, direct-first, or same-origin direct.
  const transport = sourceFetch(s);
  const send = s.preset === "anthropic" || s.preset === "oauth-anthropic"
    ? anthropicMessagesFetch(transport, { subscription: s.preset === "oauth-anthropic" })
    : transport;
  let listed: Promise<Response> | undefined;
  const catalog = () => (listed ??= (async () => {
    const headers = await authorized();
    if (s.preset === "anthropic" && s.apiKey.trim()) Object.assign(headers, { "x-api-key": s.apiKey.trim(), "anthropic-version": "2023-06-01", ...ANTHROPIC_BROWSER });
    // The same list the Chat's model menu reads (it knows each source's quirks, Anthropic's key check
    // included); the source's /models directly only when that fails.
    let ids: string[] = await listModels(s).catch(() => []);
    if (!ids.length) {
      try {
        const r = await send(`${base}/models`, { headers });
        if (r.ok) ids = ((await r.json()).data ?? []).map((m: { id: string }) => m.id).filter(Boolean);
      } catch {}
    }
    if (s.model.trim() && !ids.includes(s.model.trim())) ids.unshift(s.model.trim());
    // As the Chat's menu orders them: the newest of each family, most capable first, then the older ones.
    const { latest, older } = latestModels(newestFirst(ids, getCatalogue()));
    const hints = new Map(latest.map((m) => [m.id, m.hint ?? ""]));
    const data = [...latest.map((m) => m.id), ...older].slice(0, 400).map((id) => ({
      id, object: "model", created: 0, released: 0, owned_by: s.preset, name: modelLabel(id), description: hints.get(id) ?? "",
      context_window: 200_000, max_tokens: 32_000, type: "language", tags: ["tool-use", "vision"],
      supported_specifications: ["v2", "v3", "v4"], modalities: { input: ["text", "image"], output: ["text"] },
      supported_parameters: ["max_tokens", "temperature", "tools", "tool_choice"], pricing: { input: "0", output: "0" },
    }));
    return json(200, { object: "list", data });
  })()).then((r) => r.clone());

  return async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (!url.hostname.endsWith("vercel.sh")) return fetch(req);
    if (debug) console.debug("[bridge]", req.method, url.pathname + url.search);

    if (req.method === "POST" && url.pathname.endsWith("/language-model")) {
      const opts = JSON.parse(await req.text());
      if (debug) {
        console.debug("[bridge] request headers", JSON.stringify([...req.headers]));
        console.debug("[bridge] request", JSON.stringify({ ...opts, prompt: opts.prompt?.map((m: Json) => ({ role: m.role, content: JSON.stringify(m.content).slice(0, 200) })), tools: opts.tools?.map((t: Json) => t.name) }).slice(0, 3000));
      }
      const model = req.headers.get("ai-language-model-id") || s.model;
      const headers: Record<string, string> = { ...await authorized(), "content-type": "application/json", accept: "text/event-stream" };
      // Grok CLI's proxy routes from this header, not the body's model (grok-build is its default).
      if (s.preset === "oauth-grok") headers["x-grok-model-override"] = model;
      let r: Response;
      try {
        r = await send(`${base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(toChatCompletions(opts, model)), signal: req.signal, redirect: "manual" });
      } catch (e) {
        return json(502, { error: { message: `The model source ${base} could not be reached from this tab (${(e as Error).message}). It may refuse cross-origin requests.`, type: "network_error" } });
      }
      if (!r.ok || !r.body) {
        const text = await r.text().catch(() => "");
        return json(r.status || 502, { error: { message: `${base} answered ${r.status}: ${text.slice(0, 600)}`, type: "provider_error" } });
      }
      return new Response(toV4Stream(r.body, model), { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
    }

    // fx's model catalog (/model, the status line): the models this source serves, so a pick is
    // one the provider knows, in the catalog's shape. Its own list when it can be read, else the chosen model.
    if (req.method === "GET" && /\/models\b/.test(url.pathname)) return catalog();
    // Credits and usage reports belong to an AI Gateway account; there is none here.
    if (/credit/.test(url.pathname)) return json(200, { balance: "0", total_used: "0" });
    if (/report/.test(url.pathname)) return json(200, { results: [] });
    return json(404, { error: { message: `Not available without AI Gateway: ${url.pathname}`, type: "not_found" } });
  };
}
