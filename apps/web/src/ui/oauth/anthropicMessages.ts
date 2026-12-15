// Anthropic Messages for libfx's OpenAI Chat Completions edge.
//
// Adapted from pi-sub-anthropic 0.1.13 (MIT), whose direct-HTTP method works without
// Pi or Node. No browser library fits this boundary: the Anthropic SDK speaks Messages,
// but libfx sends and expects OpenAI Chat Completions, so both directions are translated
// here. The subscription request layout, tool prefix, billing attestation and 64k clamp
// follow pi-sub-anthropic; see anthropicMessages.LICENSE.txt.

import { noteRefusal } from "./refusal.ts";

// oxlint-disable-next-line typescript/no-explicit-any -- untrusted wire JSON in two protocols, read defensively (?., String(), typeof) where used
export type Json = Record<string, any>;
type Fetch = typeof fetch;

const API_VERSION = "2023-06-01";
const CLAUDE_VERSION = "2.1.322";
const OAUTH_MAX_OUTPUT = 64_000;
const TOOL_PREFIX = "_";
const BILLING_PREFIX = "x-anthropic-billing-header:";
const CCH_PLACEHOLDER = "cch=00000";
const CCH_SEED = 0x4d659218e32a3268n;
const IDENTITY = "You are a Claude agent, built on Anthropic's Claude Agent SDK.";
const BETAS = [
  "claude-code-20250219",
  "interleaved-thinking-2025-05-14",
  "thinking-token-count-2026-05-13",
  "context-management-2025-06-27",
  "prompt-caching-scope-2026-01-05",
  "mid-conversation-system-2026-04-07",
  "advanced-tool-use-2025-11-20",
];

const sanitize = (text: unknown): string => String(text ?? "").replace(/[\uD800-\uDFFF]/g, "�");
const toolId = (id: unknown): string => String(id ?? "").replace(/[^a-zA-Z0-9_-]/g, "_") || "_";
const toolName = (name: unknown, subscription: boolean): string => subscription ? `${TOOL_PREFIX}${String(name)}` : String(name);
const originalToolName = (name: string, subscription: boolean): string => subscription && name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;

function textOf(content: unknown): string {
  if (typeof content === "string") return sanitize(content);
  if (!Array.isArray(content)) return "";
  return content.flatMap((part) => part?.type === "text" || typeof part?.text === "string" ? [sanitize(part.text)] : []).join("\n");
}

function mediaType(value: string): string {
  const type = value.toLowerCase();
  if (type === "image/jpg") return "image/jpeg";
  return ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(type) ? type : "image/png";
}

function contentBlocks(content: unknown): string | Json[] {
  if (typeof content === "string") return sanitize(content);
  if (!Array.isArray(content)) return textOf(content);
  const blocks: Json[] = content.flatMap((part: Json | null | undefined): Json[] => {
    if (part?.type === "text" || typeof part?.text === "string") return [{ type: "text", text: sanitize(part.text) }];
    const url = part?.type === "image_url" ? part.image_url?.url : part?.type === "image" ? part.source?.url : undefined;
    if (typeof url !== "string") return [];
    const data = /^data:([^;,]+)?;base64,(.*)$/s.exec(url);
    if (data) return [{ type: "image", source: { type: "base64", media_type: mediaType(data[1] || "image/png"), data: data[2] } }];
    if (/^https?:\/\//.test(url)) return [{ type: "image", source: { type: "url", url } }];
    return [];
  });
  if (blocks.length && !blocks.some((b) => b.type === "text")) blocks.unshift({ type: "text", text: "(see attached image)" });
  return blocks;
}

function convertTools(tools: Json[], subscription: boolean): Json[] {
  return tools.map((entry, index) => {
    const fn = entry.function ?? entry;
    const schema = fn.parameters ?? { type: "object" };
    const out: Json = {
      name: toolName(fn.name, subscription),
      description: fn.description ?? "",
      input_schema: { ...schema, type: "object", properties: schema.properties ?? {}, required: schema.required ?? [] },
    };
    if (index === tools.length - 1) out.cache_control = { type: "ephemeral" };
    return out;
  });
}

function convertMessages(raw: Json[], subscription: boolean, systemPrompt: string): Json[] {
  const source = raw.filter((m) => m?.role !== "system" && m?.role !== "developer");
  const messages = subscription && systemPrompt.trim() ? [
    { role: "user", content: `<system-reminder>\n${systemPrompt}\n</system-reminder>` },
    { role: "assistant", content: "Understood." },
    ...source,
  ] : source;
  const out: Json[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (msg.role === "user") {
      const content = contentBlocks(msg.content);
      if (typeof content !== "string" || content.trim()) out.push({ role: "user", content });
    } else if (msg.role === "assistant") {
      const content: Json[] = [];
      const text = textOf(msg.content);
      if (text.trim()) content.push({ type: "text", text });
      // Reasoning from another provider has no Anthropic signature, so replay it as text.
      const reasoning = textOf(msg.reasoning_content ?? msg.reasoning);
      if (reasoning.trim()) content.push({ type: "text", text: reasoning });
      for (const call of msg.tool_calls ?? []) {
        const fn = call.function ?? call;
        let input: unknown = {};
        try { input = typeof fn.arguments === "string" ? JSON.parse(fn.arguments || "{}") : fn.arguments ?? {}; } catch {}
        content.push({ type: "tool_use", id: toolId(call.id), name: toolName(fn.name, subscription), input });
      }
      if (content.length) out.push({ role: "assistant", content });
    } else if (msg.role === "tool") {
      const results: Json[] = [];
      let j = i;
      for (; j < messages.length && messages[j]?.role === "tool"; j++) {
        const result = messages[j]!;
        results.push({
          type: "tool_result",
          tool_use_id: toolId(result.tool_call_id),
          content: contentBlocks(result.content),
          is_error: result.is_error ?? false,
        });
      }
      i = j - 1;
      out.push({ role: "user", content: results });
    }
  }

  const last = out.at(-1);
  if (Array.isArray(last?.content) && last.content.length) {
    const block = last.content.at(-1);
    if (block && typeof block === "object") block.cache_control = { type: "ephemeral" };
  }
  return out;
}

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Pi/Claude's billing header, with the cch placeholder patched after serialization. */
async function billingHeader(firstUserText: string): Promise<string> {
  const sample = [4, 7, 20].map((i) => firstUserText[i] ?? "0").join("");
  const suffix = (await sha256(`59cf53e54c78${sample}${CLAUDE_VERSION}`)).slice(0, 3);
  return `${BILLING_PREFIX} cc_version=${CLAUDE_VERSION}.${suffix}; cc_entrypoint=claude-desktop; ${CCH_PLACEHOLDER};`;
}

function randomUserId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const hash = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `user_${hash}_account_${crypto.randomUUID()}_session_${crypto.randomUUID()}`;
}

// XXH64, ported from pi-sub-anthropic's browser-independent BigInt implementation.
const P1 = 0x9e3779b185ebca87n, P2 = 0xc2b2ae3d27d4eb4fn, P3 = 0x165667b19e3779f9n;
const P4 = 0x85ebca77c2b2ae63n, P5 = 0x27d4eb2f165667c5n, MASK = 0xffffffffffffffffn;
const u64 = (v: bigint) => v & MASK;
const rotl = (v: bigint, r: bigint) => u64((v << r) | (v >> (64n - r)));
const round = (acc: bigint, input: bigint) => u64(rotl(u64(acc + u64(input * P2)), 31n) * P1);
const mergeRound = (acc: bigint, val: bigint) => u64(u64(u64(acc ^ round(0n, val)) * P1) + P4);
const avalanche = (value: bigint) => {
  let h = u64(value ^ (value >> 33n));
  h = u64(h * P2); h = u64(h ^ (h >> 29n)); h = u64(h * P3);
  return u64(h ^ (h >> 32n));
};

export function xxHash64(input: Uint8Array, seed: bigint): bigint {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const len = input.length;
  let p = 0, h: bigint;
  if (len >= 32) {
    let v1 = u64(seed + P1 + P2), v2 = u64(seed + P2), v3 = u64(seed), v4 = u64(seed - P1);
    const limit = len - 32;
    do {
      v1 = round(v1, view.getBigUint64(p, true)); v2 = round(v2, view.getBigUint64(p + 8, true));
      v3 = round(v3, view.getBigUint64(p + 16, true)); v4 = round(v4, view.getBigUint64(p + 24, true));
      p += 32;
    } while (p <= limit);
    h = u64(rotl(v1, 1n) + rotl(v2, 7n) + rotl(v3, 12n) + rotl(v4, 18n));
    h = mergeRound(h, v1); h = mergeRound(h, v2); h = mergeRound(h, v3); h = mergeRound(h, v4);
  } else h = u64(seed + P5);
  h = u64(h + BigInt(len));
  while (p + 8 <= len) { h = u64(rotl(u64(h ^ round(0n, view.getBigUint64(p, true))), 27n) * P1 + P4); p += 8; }
  if (p + 4 <= len) { h = u64(rotl(u64(h ^ u64(BigInt(view.getUint32(p, true)) * P1)), 23n) * P2 + P3); p += 4; }
  while (p < len) { h = u64(rotl(u64(h ^ u64(BigInt(input[p]!) * P5)), 11n) * P1); p++; }
  return avalanche(h);
}

function indexOf(haystack: Uint8Array, needle: Uint8Array, start = 0): number {
  outer: for (let i = start; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** Writes the low 20 bits of the seeded XXH64 over cch=00000, in place. */
function patchCch(body: Uint8Array): boolean {
  const enc = new TextEncoder();
  const marker = enc.encode(`"system":[{"type":"text","text":"${BILLING_PREFIX}`);
  const placeholder = enc.encode(CCH_PLACEHOLDER);
  const anchor = indexOf(body, marker);
  if (anchor < 0) return false;
  const at = indexOf(body, placeholder, anchor + marker.length);
  if (at < 0 || at - anchor - marker.length > 150) return false;
  const cch = (xxHash64(body, CCH_SEED) & 0xfffffn).toString(16).padStart(5, "0");
  for (let i = 0; i < 5; i++) body[at + 4 + i] = cch.charCodeAt(i);
  return true;
}

/** OpenAI request JSON to serialized Anthropic Messages JSON. Exported for wire tests. */
export async function toAnthropicRequest(input: Json, subscription: boolean): Promise<{ bytes: Uint8Array; streaming: boolean }> {
  const original = Array.isArray(input.messages) ? input.messages : [];
  const systemPrompt = original.filter((m) => m?.role === "system" || m?.role === "developer").map((m) => textOf(m.content)).filter(Boolean).join("\n\n");
  const firstUser = original.find((m) => m?.role === "user");
  const messages = convertMessages(original, subscription, systemPrompt);
  const body: Json = { model: input.model, messages };

  if (subscription) {
    body.system = [
      { type: "text", text: await billingHeader(textOf(firstUser?.content)) },
      { type: "text", text: IDENTITY, cache_control: { type: "ephemeral" } },
    ];
    body.metadata = { user_id: randomUserId() };
  } else if (systemPrompt) {
    body.system = [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }];
  }

  const tools = Array.isArray(input.tools) ? input.tools : [];
  if (tools.length) body.tools = convertTools(tools, subscription);
  if (input.tool_choice && tools.length) {
    const choice = input.tool_choice;
    body.tool_choice = typeof choice === "string"
      ? { type: choice === "required" ? "any" : choice }
      : { type: "tool", name: toolName(choice.function?.name ?? choice.name, subscription) };
  }

  const requestedMax = Number(input.max_tokens ?? input.max_completion_tokens ?? 32_000);
  body.max_tokens = Math.max(1, Math.min(subscription ? OAUTH_MAX_OUTPUT : 128_000, requestedMax));
  if (input.temperature !== undefined) body.temperature = input.temperature;
  if (input.top_p !== undefined) body.top_p = input.top_p;
  if (input.stop !== undefined) body.stop_sequences = Array.isArray(input.stop) ? input.stop : [input.stop];

  const effort = input.reasoning_effort ?? input.reasoning?.effort;
  if (effort && !["off", "none", "minimal"].includes(effort)) {
    if (/^claude-.+-4(?:-|$)/.test(input.model)) {
      const budgets: Record<string, number> = { low: 4096, medium: 10240, high: 20480, xhigh: 32768, max: 49152 };
      body.thinking = { type: "enabled", budget_tokens: Math.max(1024, Math.min(budgets[effort] ?? 10240, body.max_tokens - 1024)) };
    } else {
      body.thinking = { type: "adaptive", display: "summarized" };
      body.output_config = { effort: ["low", "medium", "high", "xhigh", "max"].includes(effort) ? effort : "high" };
    }
  }

  const streaming = input.stream === true;
  body.stream = streaming;
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  if (subscription) patchCch(bytes);
  return { bytes, streaming };
}

function usageOf(usage: Json): Json {
  const cached = Number(usage.cache_read_input_tokens ?? 0);
  const written = Number(usage.cache_creation_input_tokens ?? 0);
  const prompt = Number(usage.input_tokens ?? 0) + cached + written;
  const completion = Number(usage.output_tokens ?? 0);
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: prompt + completion,
    ...(cached ? { prompt_tokens_details: { cached_tokens: cached } } : {}),
  };
}

const finishReason = (reason: unknown): string =>
  reason === "max_tokens" ? "length" : reason === "tool_use" ? "tool_calls" : reason === "refusal" ? "content_filter" : "stop";

/** Anthropic Messages SSE to the OpenAI chunk stream libfx and gatewayBridge parse. */
export function toOpenAIStream(upstream: ReadableStream<Uint8Array>, requestedModel: string, subscription = false): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  let buffer = "", dataLines: string[] = [];
  let id = `chatcmpl-${crypto.randomUUID()}`, model = requestedModel;
  const created = Math.floor(Date.now() / 1000);
  let usage: Json = {}, finished = false, done = false, usageSent = false;
  const tools = new Map<number, number>();
  let toolSeq = 0;

  const emit = (controller: TransformStreamDefaultController<Uint8Array>, payload: Json) =>
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
  const chunk = (controller: TransformStreamDefaultController<Uint8Array>, delta: Json, finish: string | null = null) =>
    emit(controller, { id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] });
  const markDone = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (done) return;
    done = true;
    controller.enqueue(encoder.encode("data: [DONE]\n\n"));
  };
  const event = (controller: TransformStreamDefaultController<Uint8Array>, e: Json) => {
    if (e.type === "message_start") {
      id = e.message?.id ?? id; model = e.message?.model ?? model; usage = { ...usage, ...e.message?.usage };
      chunk(controller, { role: "assistant", content: "" });
    } else if (e.type === "content_block_start" && e.content_block?.type === "tool_use") {
      tools.set(e.index, toolSeq++);
      const name = originalToolName(String(e.content_block.name ?? ""), subscription);
      chunk(controller, { tool_calls: [{ index: tools.get(e.index), id: e.content_block.id, type: "function", function: { name, arguments: "" } }] });
    } else if (e.type === "content_block_start" && e.content_block?.type === "text" && e.content_block.text) {
      chunk(controller, { content: e.content_block.text });
    } else if (e.type === "content_block_delta") {
      const d = e.delta ?? {};
      if (d.type === "text_delta") chunk(controller, { content: d.text });
      else if (d.type === "thinking_delta") chunk(controller, { reasoning_content: d.thinking });
      else if (d.type === "input_json_delta") {
        const index = tools.get(e.index);
        if (index !== undefined) chunk(controller, { tool_calls: [{ index, function: { arguments: d.partial_json } }] });
      }
    } else if (e.type === "message_delta") {
      usage = { ...usage, ...e.usage };
      if (e.delta?.stop_reason && !finished) {
        finished = true;
        if (e.delta.stop_reason === "refusal") noteRefusal(e.delta.stop_details ?? e.stop_details);
        chunk(controller, {}, finishReason(e.delta.stop_reason));
      }
    } else if (e.type === "message_stop") {
      if (!finished) { finished = true; chunk(controller, {}, "stop"); }
      if (Object.keys(usage).length && !usageSent) {
        usageSent = true;
        emit(controller, { id, object: "chat.completion.chunk", created, model, choices: [], usage: usageOf(usage) });
      }
      markDone(controller);
    } else if (e.type === "error") {
      emit(controller, { error: { message: e.error?.message ?? "Anthropic stream error", type: e.error?.type ?? "api_error" } });
      markDone(controller);
    }
  };
  const parse = (controller: TransformStreamDefaultController<Uint8Array>, final = false) => {
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).replace(/\r$/, ""); buffer = buffer.slice(nl + 1);
      if (!line) {
        const raw = dataLines.join("\n"); dataLines = [];
        if (!raw || raw === "[DONE]") { if (raw === "[DONE]") markDone(controller); continue; }
        try { event(controller, JSON.parse(raw)); } catch { /* keep-alive or malformed event */ }
      } else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (final && buffer.startsWith("data:")) dataLines.push(buffer.slice(5).trimStart());
    if (final && dataLines.length) {
      try { event(controller, JSON.parse(dataLines.join("\n"))); } catch {}
      dataLines = [];
    }
  };

  return upstream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(bytes, controller) { buffer += decoder.decode(bytes, { stream: true }); parse(controller); },
    flush(controller) {
      buffer += decoder.decode(); parse(controller, true);
      if (!usageSent && Object.keys(usage).length) emit(controller, { id, object: "chat.completion.chunk", created, model, choices: [], usage: usageOf(usage) });
      markDone(controller);
    },
  }));
}

function toOpenAICompletion(message: Json, subscription: boolean): Json {
  if (message.stop_reason === "refusal") noteRefusal(message.stop_details);
  let content = "", reasoning = "";
  const calls: Json[] = [];
  for (const block of message.content ?? []) {
    if (block.type === "text") content += block.text ?? "";
    else if (block.type === "thinking") reasoning += block.thinking ?? "";
    else if (block.type === "tool_use") calls.push({ id: block.id, type: "function", function: { name: originalToolName(block.name, subscription), arguments: JSON.stringify(block.input ?? {}) } });
  }
  return {
    id: message.id, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: message.model,
    choices: [{ index: 0, message: { role: "assistant", content: content || null, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: finishReason(message.stop_reason) }],
    usage: usageOf(message.usage ?? {}),
  };
}

async function stainlessArch(): Promise<string> {
  try {
    const nav = navigator as Navigator & { userAgentData?: { getHighEntropyValues?(hints: string[]): Promise<{ architecture?: string }> } };
    const data = await nav.userAgentData?.getHighEntropyValues?.(["architecture"]);
    if (data?.architecture === "arm") return "arm64";
    if (data?.architecture === "x86") return "x64";
  } catch {}
  return "x64";
}

async function headersFor(original: Headers, subscription: boolean, thinking: boolean): Promise<Headers> {
  const headers = new Headers(original);
  if (subscription) {
    headers.delete("x-api-key");
    headers.set("anthropic-beta", [...BETAS, ...(thinking ? ["effort-2025-11-24"] : []), "fallback-credit-2026-06-01"].join(","));
    headers.set("user-agent", `claude-cli/${CLAUDE_VERSION} (external, claude-desktop)`);
    headers.set("x-app", "cli");
    headers.set("x-client-request-id", crypto.randomUUID());
    headers.set("connection", "keep-alive");
    headers.set("accept-encoding", "gzip, deflate, br");
    headers.set("x-stainless-arch", await stainlessArch());
    headers.set("x-stainless-lang", "js");
    headers.set("x-stainless-os", "Linux");
    headers.set("x-stainless-package-version", "0.94.0");
    headers.set("x-stainless-retry-count", "0");
    headers.set("x-stainless-runtime", "node");
    headers.set("x-stainless-runtime-version", "v26.3.0");
    headers.set("x-stainless-timeout", "600");
  } else {
    const authorization = headers.get("authorization");
    if (!headers.has("x-api-key") && authorization?.startsWith("Bearer ")) headers.set("x-api-key", authorization.slice(7));
    headers.delete("authorization");
  }
  headers.set("accept", "text/event-stream");
  headers.set("content-type", "application/json");
  headers.set("anthropic-version", API_VERSION);
  headers.set("anthropic-dangerous-direct-browser-access", "true");
  return headers;
}

/**
 * Wraps any transport (direct, extension or Relay). Only Chat Completions is translated;
 * `/models` and every other request pass through unchanged.
 */
export function anthropicMessagesFetch(net: Fetch, { subscription }: { subscription: boolean }): Fetch {
  return async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (req.method !== "POST" || !url.pathname.endsWith("/chat/completions")) return net(req);
    const source = JSON.parse(await req.text());
    const converted = await toAnthropicRequest(source, subscription);
    url.pathname = url.pathname.replace(/\/chat\/completions\/?$/, "/messages");
    const response = await net(url, {
      method: "POST",
      headers: await headersFor(req.headers, subscription, !!(source.reasoning_effort ?? source.reasoning?.effort)),
      body: converted.bytes.buffer as ArrayBuffer,
      signal: req.signal,
      redirect: "manual",
    });
    if (!response.ok) return response;
    if (!converted.streaming) {
      const message = await response.json();
      return new Response(JSON.stringify(toOpenAICompletion(message, subscription)), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (!response.body) return response;
    return new Response(toOpenAIStream(response.body, source.model, subscription), { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
  };
}
