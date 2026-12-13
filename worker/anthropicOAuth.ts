// The one network hop Anthropic's copy-code OAuth needs: its token hosts refuse browser
// CORS. This stateless, same-origin endpoint accepts only the Claude Code public client's
// authorization-code and refresh grants. No client secret, storage, cookies or logging.
// Codes and tokens transit the Worker; the browser keeps the resulting tokens in IndexedDB.
const PATH = "/oauth/anthropic/token";
const CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
const REDIRECT = "https://console.anthropic.com/oauth/code/callback";
const UPSTREAM = "https://console.anthropic.com/v1/oauth/token";
const MAX_BODY = 24 * 1024;

const json = (status: number, error: string) => new Response(JSON.stringify({ error }), {
  status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
});

export async function handleAnthropicOAuth(request: Request): Promise<Response | null> {
  if (new URL(request.url).pathname !== PATH) return null;
  if (request.method !== "POST") return json(405, "Method not allowed.");
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return json(415, "Expected JSON.");

  let input: any;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json(413, "Request too large.");
    input = JSON.parse(text);
  } catch {
    return json(400, "Invalid JSON.");
  }
  if (!input || typeof input !== "object" || Array.isArray(input) || input.client_id !== CLIENT_ID) return json(400, "Invalid OAuth client.");

  let body: Record<string, string>;
  if (input.grant_type === "authorization_code") {
    if (input.redirect_uri !== REDIRECT || typeof input.code !== "string" || !input.code || typeof input.state !== "string" || !input.state || typeof input.code_verifier !== "string" || input.code_verifier.length < 43 || input.code_verifier.length > 128)
      return json(400, "Invalid authorization grant.");
    body = { grant_type: input.grant_type, client_id: CLIENT_ID, code: input.code, state: input.state, redirect_uri: REDIRECT, code_verifier: input.code_verifier };
  } else if (input.grant_type === "refresh_token") {
    if (typeof input.refresh_token !== "string" || !input.refresh_token || input.refresh_token.length > MAX_BODY) return json(400, "Invalid refresh grant.");
    body = { grant_type: input.grant_type, client_id: CLIENT_ID, refresh_token: input.refresh_token };
  } else {
    return json(400, "Unsupported grant.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(UPSTREAM, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
    });
  } catch {
    return json(502, "Anthropic is unreachable.");
  }
  const text = await upstream.text();
  if (text.length > 128 * 1024) return json(502, "Anthropic sent an invalid response.");
  return new Response(text, {
    status: upstream.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
