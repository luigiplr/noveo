// POST /turn: short-lived Cloudflare Realtime TURN credentials, for a shared session whose
// browsers can't reach each other directly (src/collab/session.ts asks only then). Stateless:
// it holds no session and sees none of its data, which stays encrypted end to end. The TURN
// key (infra/turn.tf) and its API token are Worker secrets, never in the repo.

export type TurnEnv = {
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** Workers rate limiting (wrangler.jsonc ratelimits): a few asks a minute per address. */
  TURN_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function serveTurn(request: Request, env: TurnEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/turn") return null;
  if (request.method !== "POST") return json(405, { error: "POST only" });
  // Only our own page asks (a browser sends its origin on a POST).
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== url.host) return json(403, { error: "wrong origin" });
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json(503, { error: "TURN isn't set up" });
  if (env.TURN_LIMIT) {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (!(await env.TURN_LIMIT.limit({ key: ip })).success) return json(429, { error: "too many requests" });
  }
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl: 3600 }),
  });
  if (!r.ok) return json(502, { error: `TURN answered ${r.status}` });
  const body = (await r.json()) as { iceServers?: RTCIceServer | RTCIceServer[] };
  const list = Array.isArray(body.iceServers) ? body.iceServers : body.iceServers ? [body.iceServers] : [];
  // Browsers block port 53 (Cloudflare's docs say to drop those URLs).
  const iceServers = list
    .map((s) => ({ ...s, urls: ([] as string[]).concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) }))
    .filter((s) => s.urls.length);
  return json(200, { iceServers });
}
