// Pro and credits, from the tab. Stripe's pages open in a new tab (a redirect would reload this
// one and stop Linux); public/billing/done.html tells this tab on a BroadcastChannel when it's back.
import { authClient, must } from "./client";

export type Credits = {
  monthly: number;
  topup: number;
  resetsAt: number | null;
  pro: boolean;
  usage: { model: string; micros: number; requests: number }[];
  topups: number[];
};

export const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export async function getCredits(): Promise<Credits | null> {
  const r = await fetch("/api/credits", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as Credits) : null;
}

/** Opens a tab now (inside the click, so it isn't blocked), then sends it to Stripe. */
async function inNewTab(url: () => Promise<string | null | undefined>) {
  const w = window.open("about:blank", "_blank");
  try {
    const to = await url();
    if (!to) throw new Error("Stripe didn't answer. Try again.");
    if (w) w.location.href = to; else location.assign(to);
  } catch (e) {
    w?.close();
    throw e;
  }
}

export const buyCredits = (amount: number) =>
  inNewTab(async () => {
    const r = await fetch("/api/credits/checkout", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ dollars: amount }) });
    const body = (await r.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (!r.ok) throw new Error(body?.error ?? "Couldn't open Checkout.");
    return body?.url;
  });

const done = `${location.origin}/billing/done.html`;

export const upgradeToPro = () =>
  inNewTab(async () => {
    const c = await authClient();
    const data = must(await c.subscription.upgrade({ plan: "pro", successUrl: done, cancelUrl: `${done}?cancelled=1`, disableRedirect: true })) as { url?: string } | null;
    return data?.url;
  });

export const openBillingPortal = () =>
  inNewTab(async () => {
    const c = await authClient();
    const data = must(await c.subscription.billingPortal({ returnUrl: done, disableRedirect: true })) as { url?: string } | null;
    return data?.url;
  });

/** Calls `fn` when a Stripe tab comes back to public/billing/done.html. */
export function onBillingReturn(fn: () => void) {
  const ch = new BroadcastChannel("noveo-billing");
  ch.onmessage = () => fn();
  return () => ch.close();
}
