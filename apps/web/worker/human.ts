// GET /api/human: the Turnstile site key the terms step shows its check with (Agree in
// src/components/factory/WelcomeDialog.tsx), or null until Turnstile is set up (infra/turnstile.tf).
// Public: it's needed before there's any account, and the key is public by design.
import { turnstileOn, type TurnstileEnv } from "./sites/turnstile";

export function serveHuman(request: Request, env: TurnstileEnv): Response | null {
  if (new URL(request.url).pathname !== "/api/human" || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const siteKey = turnstileOn(env, false) ? env.TURNSTILE_SITE_KEY! : null;
  return new Response(JSON.stringify({ siteKey }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
}
