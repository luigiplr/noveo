// /api/ai/v1: models without your own key, paid with Noveo credits. OpenAI's chat completions
// shape (what the agent speaks to any OpenAI-compatible server), passed to Cloudflare AI Gateway's
// compat endpoint, which calls the provider with keys only the gateway holds.
//
// Each request holds back its most possible cost before it starts and is charged what it used
// when it ends (./ledger.ts), from the usage the provider reports.
//
// Zero data retention: prompts and replies are never stored or logged, here or at Cloudflare.
// The gateway (infra/credits.tf) has ZDR on, logs, Logpush and cache off, and pays the provider
// through Unified Billing (ZDR covers only that path, so no provider key is sent from here).
// Each request also asks for no log and no cache, and carries no metadata about who sent it.
import { sessionOf, type AccountsEnv } from "../auth";
import type { D1 } from "../sites/bindings";
import { reserve, settle } from "./ledger";
import { ceilingOf, costOf, MODELS, type Usage } from "./prices";

export type CreditsEnv = AccountsEnv & {
  /** AI Gateway (infra/credits.tf): its name, and a token for it (cf-aig-authorization, a secret). */
  AI_GATEWAY_ID?: string;
  AI_GATEWAY_TOKEN?: string;
};

type Ctx = { waitUntil(p: Promise<unknown>): void };

const oaiError = (status: number, message: string, type = "invalid_request_error") =>
  new Response(JSON.stringify({ error: { message, type } }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

type OaiUsage = { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
const usageOf = (u: OaiUsage): Usage => ({ prompt: u.prompt_tokens ?? 0, completion: u.completion_tokens ?? 0, cacheRead: u.prompt_tokens_details?.cached_tokens ?? 0, cacheWrite: 0 });

/** Reads a streamed reply to its end and returns the usage chunk (stream_options.include_usage), or an estimate. */
async function streamedUsage(body: ReadableStream<Uint8Array>, promptEstimate: number): Promise<Usage> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "", chars = 0, found: Usage | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:") || line === "data: [DONE]") continue;
      try {
        const chunk = JSON.parse(line.slice(5)) as { usage?: OaiUsage | null; choices?: { delta?: { content?: string } }[] };
        if (chunk.usage) found = usageOf(chunk.usage);
        chars += chunk.choices?.[0]?.delta?.content?.length ?? 0;
      } catch { /* a partial or non-JSON line */ }
    }
  }
  // No usage chunk (a provider that doesn't send one): the prompt estimate and the text that came.
  return found ?? { prompt: promptEstimate, completion: Math.ceil(chars / 3.5), cacheRead: 0, cacheWrite: 0 };
}

export async function serveAi(request: Request, env: CreditsEnv, ctx: Ctx): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/ai/v1/")) return null;
  const path = url.pathname.slice("/api/ai/v1".length);
  if (request.method === "GET" && path === "/models") {
    return Response.json({ object: "list", data: Object.entries(MODELS).map(([id, m]) => ({ id, object: "model", owned_by: "noveo", name: m.label })) });
  }
  if (request.method !== "POST" || path !== "/chat/completions") return oaiError(404, "Not found.");
  if (!env.DB || !env.AI_GATEWAY_ID || !env.AI_GATEWAY_TOKEN || !env.CF_ACCOUNT_ID) return oaiError(503, "Noveo credits aren't set up here.", "server_error");
  const session = await sessionOf(request, env);
  if (!session) return oaiError(401, "Sign in to your Noveo account to use credits.", "authentication_error");
  const userId = session.user.id;
  const db = env.DB as unknown as D1;

  const raw = await request.text();
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return oaiError(400, "Send JSON."); }
  const model = String(body.model ?? "");
  const m = MODELS[model];
  if (!m) return oaiError(400, `Noveo credits cover ${Object.keys(MODELS).join(", ")}.`);
  const asked = Number(body.max_completion_tokens ?? body.max_tokens ?? 16_000);
  const maxTokens = Math.min(Math.max(1, Number.isFinite(asked) ? asked : 16_000), 64_000);
  delete body.max_completion_tokens;
  body.max_tokens = maxTokens;
  body.model = m.gateway;
  const stream = body.stream === true;
  if (stream) body.stream_options = { ...(body.stream_options as object | undefined), include_usage: true };

  const ceiling = ceilingOf(model, raw.length, maxTokens);
  const hold = await reserve(db, userId, ceiling);
  if (!hold) return oaiError(402, "You're out of Noveo credits. Add some, or use your own key.", "insufficient_quota");
  const id = `req_${crypto.randomUUID()}`;
  const promptEstimate = Math.ceil(raw.length / 3.5);

  let upstream: Response;
  try {
    upstream = await fetch(`https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-aig-authorization": `Bearer ${env.AI_GATEWAY_TOKEN}`,
        // Belt and braces over the gateway's own settings: no log, no payload, no cache.
        "cf-aig-collect-log": "false",
        "cf-aig-collect-log-payload": "false",
        "cf-aig-skip-cache": "true",
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });
  } catch {
    await settle(db, userId, hold, 0, id, model);
    return oaiError(502, "Couldn't reach the model. Try again.", "server_error");
  }
  if (!upstream.ok || !upstream.body) {
    await settle(db, userId, hold, 0, id, model);
    return new Response(upstream.body, { status: upstream.status, headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" } });
  }

  if (!stream) {
    const json = (await upstream.json()) as { usage?: OaiUsage; model?: string };
    await settle(db, userId, hold, costOf(model, json.usage ? usageOf(json.usage) : { prompt: promptEstimate, completion: maxTokens, cacheRead: 0, cacheWrite: 0 }), id, model);
    json.model = model;
    return Response.json(json, { headers: { "cache-control": "no-store" } });
  }

  // One copy to the tab, one read to its end for the bill, even if the tab stops listening.
  const [toClient, toMeter] = upstream.body.tee();
  ctx.waitUntil(streamedUsage(toMeter, promptEstimate).then((u) => settle(db, userId, hold, costOf(model, u), id, model)).catch((e) => console.error("[credits] settle", e)));
  return new Response(toClient, { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
