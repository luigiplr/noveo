// libfx already serializes and parses Responses API streams for its Codex provider.
// OpenAI's Sign in with ChatGPT tokens use the same protocol at api.openai.com instead.
// Point those requests at the public API and leave Codex-only headers behind. Both the token
// and model APIs go through the visitor's extension or paired Relay app, never a direct page fetch.
import { relayedFetch } from "@/net";

const CODEX = "https://chatgpt.com/backend-api/codex";
const API = "https://api.openai.com/v1";
const KEEP_HEADERS = new Set(["accept", "authorization", "content-type", "idempotency-key", "openai-beta"]);

export const openAIResponsesFetch: typeof fetch = async (input, init) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.origin + url.pathname !== `${CODEX}/responses` && url.origin + url.pathname !== `${CODEX}/models`) return relayedFetch(req);
  const target = `${API}${url.pathname.endsWith("/responses") ? "/responses" : "/models"}`;
  const headers = new Headers();
  req.headers.forEach((value, key) => { if (KEEP_HEADERS.has(key)) headers.set(key, value); });
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  return relayedFetch(target, { method: req.method, headers, body, signal: req.signal, redirect: "manual" });
};
