// /api/credits: the balance and this month's use, and a Checkout page for a top-up.
import { sessionOf } from "../auth";
import { hasPro } from "../billing/entitlement";
import { TOPUPS, topupCheckout, type BillingEnv } from "../billing/stripe";
import type { D1 } from "../sites/bindings";
import { balanceOf, usageSince } from "./ledger";
import type { CreditsEnv } from "./proxy";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export async function serveCredits(request: Request, env: CreditsEnv & BillingEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/credits" && url.pathname !== "/api/credits/checkout") return null;
  if (!env.DB) return json(503, { error: "Credits aren't set up here." });
  const origin = request.headers.get("origin");
  if (request.method !== "GET" && origin && new URL(origin).host !== url.host) return json(403, { error: "Wrong origin." });
  const session = await sessionOf(request, env);
  if (!session) return json(401, { error: "Sign in first." });
  const db = env.DB as unknown as D1;

  if (request.method === "GET" && url.pathname === "/api/credits") {
    const [balance, pro] = await Promise.all([balanceOf(db, session.user.id), hasPro(env, session.user.id)]);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    return json(200, { ...balance, pro, usage: await usageSince(db, session.user.id, monthStart.getTime()), topups: TOPUPS });
  }
  if (request.method === "POST" && url.pathname === "/api/credits/checkout") {
    const { dollars } = (await request.json().catch(() => ({}))) as { dollars?: number };
    if (!TOPUPS.includes(dollars as (typeof TOPUPS)[number])) return json(400, { error: `Top-ups are $${TOPUPS.join(", $")}.` });
    try {
      return json(200, { url: await topupCheckout(env, db, session.user, dollars!, url.origin) });
    } catch (e) {
      console.error("[credits] checkout", e);
      return json(502, { error: "Couldn't open Checkout. Try again." });
    }
  }
  return json(404, { error: "Not found." });
}
