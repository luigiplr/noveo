// The Noveo account in this tab (worker/auth). Free never needs one: agreeing to the terms gives
// the browser an anonymous account (an id, nothing that names anyone), and signing in is only for
// Pro. Views see `user` for a real account only; an anonymous one is `guest`. A browser that has
// no session never asks the server: a hint in localStorage says whether there may be one.
import { useSyncExternalStore } from "react";
import { termsAccepted } from "@/legal";

/**
 * Accounts are live: D1, the auth secrets and the OAuth apps exist (infra/accounts.tf,
 * worker/auth). Off, Settings shows no Noveo page and nothing here calls the server.
 */
export const ACCOUNTS_LIVE = true;

/**
 * Pro (hosting on noveo.site, model credits, the plan and its billing) is offered. Off, an account
 * is only a sign-in: no plan, credits or Noveo hosting show. The Worker has its own switch, the
 * PRO_LIVE var in wrangler.jsonc, so Stripe can't be reached around the app either.
 */
export const PRO_LIVE = false;

/**
 * Hosting on noveo.site is offered: free with a signed-in account, with more room on Pro. Off, no
 * Noveo hosting shows. The Worker has its own switch, the FREE_HOSTING var in wrangler.jsonc.
 */
export const HOSTING_LIVE = true;

export type AccountUser = { id: string; email: string; name: string; image?: string | null; isAnonymous?: boolean | null };
/** `user`: a real account (signed in). `guest`: this browser's anonymous account's id. */
export type AccountState = { status: "out" | "loading" | "in"; user: AccountUser | null; guest: string | null };

const HINT = "noveo.account";
const hint = () => { try { return localStorage.getItem(HINT) === "1"; } catch { return false; } };
const setHint = (on: boolean) => { try { if (on) localStorage.setItem(HINT, "1"); else localStorage.removeItem(HINT); } catch { /* private window: the session still works this visit */ } };

let state: AccountState = { status: "out", user: null, guest: null };
let started = false;
const listeners = new Set<() => void>();
const set = (next: AccountState) => { state = next; listeners.forEach((l) => l()); };

/** Asks the server who is signed in (one request; the session cookie is httpOnly). */
async function refreshSession(): Promise<AccountUser | null> {
  try {
    const r = await fetch("/api/auth/get-session", { credentials: "same-origin", cache: "no-store" });
    const body = r.ok ? ((await r.json()) as { user?: AccountUser } | null) : null;
    const any = body?.user ?? null;
    const user = any && !any.isAnonymous ? any : null;
    setHint(!!any);
    set({ status: user ? "in" : "out", user, guest: any?.isAnonymous ? any.id : null });
    return user;
  } catch {
    // Offline or not set up here: keep the hint, show signed out for now.
    set({ status: "out", user: null, guest: null });
    return null;
  }
}

/**
 * Once the terms are agreed to, this browser has an account from then on: an anonymous one until
 * someone signs in (worker/auth/options.ts). Starts it when there is no session; safe to call often.
 * `human`: the terms step's Turnstile token, which the server asks for once Turnstile is set up.
 * Without one (a later visit whose session lapsed, a sign-out) the server refuses: nothing in the
 * page needs the anonymous account, so it waits until the terms are next agreed to, and the
 * refusal is remembered (HUMAN_NEEDED) so later loads don't ask again without a token.
 */
const HUMAN_NEEDED = "noveo.humanCheck";
const humanNeeded = () => { try { return localStorage.getItem(HUMAN_NEEDED) === "1"; } catch { return false; } };
const setHumanNeeded = (on: boolean) => { try { if (on) localStorage.setItem(HUMAN_NEEDED, "1"); else localStorage.removeItem(HUMAN_NEEDED); } catch { /* private window: asked again next load */ } };

let starting: Promise<void> | null = null;
export function ensureGuest(human?: string): Promise<void> {
  if (!ACCOUNTS_LIVE || !termsAccepted() || state.user || state.guest || (!human && humanNeeded())) return Promise.resolve();
  return (starting ??= (async () => {
    try {
      const r = await fetch("/api/auth/sign-in/anonymous", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", ...(human ? { "x-turnstile-token": human } : {}) }, body: "{}" });
      if (r.ok) { setHumanNeeded(false); await signedIn(); }
      else if (r.status === 403 && ((await r.json().catch(() => null)) as { code?: string } | null)?.code === "HUMAN_CHECK") setHumanNeeded(true);
    } catch {
      /* offline, or accounts aren't set up here: tried again next load */
    } finally {
      starting = null;
    }
  })());
}

/** After a sign-in: the session is set; read it back. */
export const signedIn = () => { setHint(true); return refreshSession(); };

/** Signed out (or the account deleted): back to an anonymous account, as after agreeing (once Turnstile is on, only after agreeing again). */
export function clearSession() {
  setHint(false);
  set({ status: "out", user: null, guest: null });
  void ensureGuest();
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!started) {
    started = true;
    if (ACCOUNTS_LIVE && hint()) { set({ status: "loading", user: null, guest: null }); void refreshSession().then(() => ensureGuest()); }
    else void ensureGuest();
  }
  return () => listeners.delete(l);
}

export function useAccount<T>(pick: (s: AccountState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

export const accountState = () => state;
