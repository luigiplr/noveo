// The Noveo account in this tab (worker/auth). Free never needs one, so a browser that has never
// signed in never asks the server: a hint in localStorage says whether there may be a session.
import { useSyncExternalStore } from "react";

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

export type AccountUser = { id: string; email: string; name: string; image?: string | null };
export type AccountState = { status: "out" | "loading" | "in"; user: AccountUser | null };

const HINT = "noveo.account";
const hint = () => { try { return localStorage.getItem(HINT) === "1"; } catch { return false; } };
const setHint = (on: boolean) => { try { if (on) localStorage.setItem(HINT, "1"); else localStorage.removeItem(HINT); } catch { /* private window: the session still works this visit */ } };

let state: AccountState = { status: "out", user: null };
let started = false;
const listeners = new Set<() => void>();
const set = (next: AccountState) => { state = next; listeners.forEach((l) => l()); };

/** Asks the server who is signed in (one request; the session cookie is httpOnly). */
export async function refreshSession(): Promise<AccountUser | null> {
  try {
    const r = await fetch("/api/auth/get-session", { credentials: "same-origin", cache: "no-store" });
    const body = r.ok ? ((await r.json()) as { user?: AccountUser } | null) : null;
    const user = body?.user ?? null;
    setHint(!!user);
    set({ status: user ? "in" : "out", user });
    return user;
  } catch {
    // Offline or not set up here: keep the hint, show signed out for now.
    set({ status: "out", user: null });
    return null;
  }
}

/** After a sign-in: the session is set; read it back. */
export const signedIn = () => { setHint(true); return refreshSession(); };

export function clearSession() {
  setHint(false);
  set({ status: "out", user: null });
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!started) {
    started = true;
    if (ACCOUNTS_LIVE && hint()) { set({ status: "loading", user: null }); void refreshSession(); }
  }
  return () => listeners.delete(l);
}

export function useAccount<T>(pick: (s: AccountState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

export const accountState = () => state;
