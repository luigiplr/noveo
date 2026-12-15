// Turnstile, Cloudflare's check that a person is there: on a free account's first publish of a
// new name.noveo.site (./api.ts `own`; updates to a site the account has, and Pro, never ask), and
// on agreeing to the terms, which starts the browser's anonymous account (worker/auth/options.ts).
// The widget is infra/turnstile.tf; Publish shows it (src/components/factory/deploy/HumanCheck.tsx)
// with the site key GET /api/sites hands out. No runtime imports, so scripts/sites-turnstile.test.mjs
// loads this file as is.

export type TurnstileEnv = {
  /** The widget's secret (wrangler secret put TURNSTILE_SECRET). Unset (dev, or before it's set up): no check, and new sites publish without one. */
  TURNSTILE_SECRET?: string;
  /** The widget's public site key (a wrangler.jsonc var), for the page. */
  TURNSTILE_SITE_KEY?: string;
};

/** The action the widget is rendered with, so a token made for anything else doesn't pass. */
export const TURNSTILE_ACTION = "publish";
/** The terms step's action (src/components/factory/WelcomeDialog.tsx Agree). */
export const TERMS_ACTION = "terms";

type Verdict = { success: boolean; action?: string; "error-codes"?: string[] };
export type Verify = (token: string, secret: string, ip: string | null) => Promise<Verdict>;

/** Cloudflare's siteverify: each token passes once, within five minutes of the check. */
const siteverify: Verify = async (token, secret, ip) => {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  if (!r.ok) throw new Error(`siteverify answered ${r.status}`);
  return (await r.json()) as Verdict;
};

/** Whether the page should show the check: Turnstile is set up, and the account is free. */
export const turnstileOn = (env: TurnstileEnv, pro: boolean) => !!env.TURNSTILE_SECRET && !!env.TURNSTILE_SITE_KEY && !pro;

/** Null when a new site may go up; otherwise what to tell the person. */
export async function humanProblem(env: TurnstileEnv, opts: { pro: boolean; token: string | null; ip: string | null; action?: string }, verify: Verify = siteverify): Promise<string | null> {
  const action = opts.action ?? TURNSTILE_ACTION;
  // Without the secret and site key (dev, or before the owner sets them) there's no check: new sites publish as before.
  if (!turnstileOn(env, opts.pro) || !env.TURNSTILE_SECRET) return null;
  if (!opts.token || opts.token.length > 2048) return action === TURNSTILE_ACTION ? "Confirm you're a person, then publish again." : "Confirm you're a person first.";
  let verdict: Verdict;
  try {
    verdict = await verify(opts.token, env.TURNSTILE_SECRET, opts.ip);
  } catch (e) {
    console.error("[sites] turnstile", e);
    return "Couldn't check that you're a person. Try again.";
  }
  if (!verdict.success || (verdict.action && verdict.action !== action)) return "That check expired. Confirm you're a person again.";
  return null;
}
