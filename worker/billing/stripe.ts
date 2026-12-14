// Billing, all through Stripe: Pro is a subscription (Better Auth's Stripe plugin keeps it in the
// `subscription` table), credit top-ups are one-time Checkout payments. Stripe's webhook
// (/api/auth/stripe/webhook) is the only thing that adds credits.
import { Stripe } from "stripe";
import { stripe as stripePlugin } from "@better-auth/stripe";
import type { D1 } from "../sites/bindings";
import { addTopup, grantMonthly } from "../credits/ledger";

export type BillingEnv = {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** The Pro plan's monthly price (price_…). */
  STRIPE_PRO_PRICE?: string;
  /** "1" once Pro is sold (wrangler.jsonc vars). Off, nothing reaches Stripe: no checkout, no webhook. */
  PRO_LIVE?: string;
};

/** Top-ups on offer, in dollars. */
export const TOPUPS = [10, 25, 50] as const;

let client: Stripe | undefined;
export function stripeOf(env: BillingEnv): Stripe | null {
  if (!env.STRIPE_SECRET_KEY) return null;
  return (client ??= new Stripe(env.STRIPE_SECRET_KEY, { httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 1 }));
}

/** The plugin for worker/auth/options.ts, or null while Pro isn't sold or Stripe isn't set up (local dev). */
export function billingPlugin(env: BillingEnv, db: unknown) {
  if (env.PRO_LIVE !== "1") return null;
  const s = stripeOf(env);
  if (!s || !env.STRIPE_WEBHOOK_SECRET || !env.STRIPE_PRO_PRICE) return null;
  const d1 = db as D1;
  return stripePlugin({
    stripeClient: s,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
    // A Stripe customer only once someone pays: Free never touches Stripe.
    createCustomerOnSignUp: false,
    subscription: { enabled: true, plans: [{ name: "pro", priceId: env.STRIPE_PRO_PRICE }] },
    onEvent: async (event) => {
      if (event.type === "checkout.session.completed") {
        const cs = event.data.object;
        if (cs.mode === "payment" && cs.payment_status === "paid" && cs.metadata?.kind === "topup" && cs.metadata.userId) {
          await addTopup(d1, cs.metadata.userId, cs.id, Number(cs.metadata.micros));
        }
      }
      if (event.type === "invoice.paid") {
        const inv = event.data.object;
        if (!inv.billing_reason?.startsWith("subscription") || !inv.customer) return;
        const customer = typeof inv.customer === "string" ? inv.customer : inv.customer.id;
        const user = await d1.prepare(`select "id" from "user" where "stripeCustomerId" = ?`).bind(customer).first<{ id: string }>();
        if (!user) return;
        const end = inv.lines?.data?.[0]?.period?.end;
        await grantMonthly(d1, user.id, inv.id ?? `invoice:${event.id}`, end ? end * 1000 : null);
      }
    },
  });
}

/** A Checkout page for a top-up; it opens in a new tab so this one keeps running. */
export async function topupCheckout(env: BillingEnv, db: D1, user: { id: string; email: string }, dollars: number, origin: string) {
  const s = stripeOf(env);
  if (!s) throw new Error("Billing isn't set up here.");
  const row = await db.prepare(`select "stripeCustomerId" from "user" where "id" = ?`).bind(user.id).first<{ stripeCustomerId: string | null }>();
  let customer = row?.stripeCustomerId ?? null;
  if (!customer) {
    customer = (await s.customers.create({ email: user.email, metadata: { userId: user.id } })).id;
    await db.prepare(`update "user" set "stripeCustomerId" = ? where "id" = ?`).bind(customer, user.id).run();
  }
  const micros = dollars * 1_000_000;
  const cs = await s.checkout.sessions.create({
    mode: "payment",
    customer,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: dollars * 100, product_data: { name: `Noveo credits, $${dollars}` } } }],
    metadata: { kind: "topup", userId: user.id, micros: String(micros) },
    success_url: `${origin}/billing/done.html`,
    cancel_url: `${origin}/billing/done.html?cancelled=1`,
  });
  return cs.url;
}
