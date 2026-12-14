#!/usr/bin/env node
// Sets up Stripe for Noveo Pro, from your own terminal: the Pro product and its $20/month price,
// the webhook to noveo.dev, and the Worker's three Stripe secrets. The secret key is read with
// the input hidden (or from STRIPE_SECRET_KEY) and goes only to Stripe and `wrangler secret put`;
// nothing secret is printed.
//
//   node scripts/stripe-setup.mjs            (asks for the key; sk_test_… first, sk_live_… later)
//
// Safe to run again: the price is found by its lookup key, and the webhook is replaced (Stripe
// shows a webhook's signing secret only when it is made). Top-ups need no products: their price is
// set at Checkout (worker/billing/stripe.ts).
import { spawnSync } from "node:child_process";
import { Stripe } from "stripe";

const SITE = process.env.NOVEO_SITE ?? "https://noveo.dev";
const WEBHOOK_URL = `${SITE}/api/auth/stripe/webhook`;
const LOOKUP = "noveo_pro_monthly";
// What Better Auth's Stripe plugin and the credit ledger listen for (worker/billing/stripe.ts).
const EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
];
const WRANGLER_ENV = { ...process.env, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME ?? `${process.env.HOME}/.config/wrangler-v0id` };

/** A line read from the terminal without echoing it. */
function askHidden(question) {
  return new Promise((resolve) => {
    const { stdin, stdout } = process;
    stdout.write(question);
    if (!stdin.isTTY) {
      let s = "";
      stdin.setEncoding("utf8");
      stdin.on("data", (c) => (s += c)).on("end", () => resolve(s.trim()));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let s = "";
    const on = (ch) => {
      if (ch === "\r" || ch === "\n" || ch === "\u0004") {
        stdin.setRawMode(false); stdin.pause(); stdin.off("data", on); stdout.write("\n"); resolve(s.trim());
      } else if (ch === "\u0003") {
        stdout.write("\n"); process.exit(130);
      } else if (ch === "\u007f") s = s.slice(0, -1);
      else s += ch;
    };
    stdin.on("data", on);
  });
}

/** `wrangler secret put NAME` on the noveo Worker, the value on stdin (never on the command line). */
function putSecret(name, value) {
  const r = spawnSync("npx", ["wrangler", "secret", "put", name, "--name", "noveo"], { input: value, env: WRANGLER_ENV, stdio: ["pipe", "ignore", "pipe"], encoding: "utf8" });
  if (r.status !== 0) throw new Error(`wrangler secret put ${name} failed: ${(r.stderr || "").trim().split("\n").slice(-3).join(" ")}`);
  console.log(`  set ${name} on the noveo Worker`);
}

const key = process.env.STRIPE_SECRET_KEY || (await askHidden("Stripe secret key (sk_test_… or sk_live_…, hidden): "));
if (!/^(sk|rk)_(test|live)_/.test(key)) { console.error("That doesn't look like a Stripe secret key."); process.exit(1); }
const live = key.includes("_live_");
const stripe = new Stripe(key, { maxNetworkRetries: 2 });

console.log(`Stripe ${live ? "LIVE" : "test"} mode`);

// Pro: one product, one $20/month price, found again by its lookup key.
let price = (await stripe.prices.list({ lookup_keys: [LOOKUP], active: true, limit: 1 })).data[0];
if (price) console.log(`  Pro price already there: ${price.id}`);
else {
  const product = await stripe.products.create({
    name: "Noveo Pro",
    description: "Hosting on noveo.site and $20 of AI credits a month.",
    metadata: { noveo: "pro" },
  });
  price = await stripe.prices.create({
    product: product.id, currency: "usd", unit_amount: 2000, recurring: { interval: "month" },
    lookup_key: LOOKUP, nickname: "Pro monthly",
  });
  console.log(`  made Noveo Pro and its price ${price.id}`);
}

// The webhook: an old one to the same URL goes, so the new signing secret is the only one.
for await (const ep of stripe.webhookEndpoints.list({ limit: 100 })) {
  if (ep.url === WEBHOOK_URL) { await stripe.webhookEndpoints.del(ep.id); console.log(`  removed the old webhook ${ep.id}`); }
}
const hook = await stripe.webhookEndpoints.create({ url: WEBHOOK_URL, enabled_events: EVENTS, description: "Noveo accounts (Better Auth) and credits" });
console.log(`  made the webhook to ${WEBHOOK_URL}`);

putSecret("STRIPE_SECRET_KEY", key);
putSecret("STRIPE_WEBHOOK_SECRET", hook.secret);
putSecret("STRIPE_PRO_PRICE", price.id);
console.log("Done. Billing turns on with the Worker's next request; no deploy needed.");
