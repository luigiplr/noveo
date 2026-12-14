// A backend's credential in this browser's IndexedDB (key `backend.token.<provider>`), never in
// the guest disk or the log: a pasted token as a plain string (as it always was), or a sign-in's
// tokens (./oauth.ts). freshToken renews a sign-in's access token before it runs out.
import { kv } from "@/ui/kv";
import { messageOf } from "@/ui/oauth/core";
import { PROVIDER_LABEL, type BackendProvider } from "./format";

export type BackendCredential = {
  token: string;
  /** Set by a sign-in; a pasted token has neither. */
  refreshToken?: string;
  /** Milliseconds since the epoch. */
  expiresAt?: number;
  signedIn?: boolean;
};

/** Fired when a credential is saved or forgotten, so the Backend card reads it again. */
export const BACKEND_TOKEN_EVENT = "noveo:backend-token";
const key = (p: BackendProvider) => `backend.token.${p}`;

export async function loadCredential(p: BackendProvider): Promise<BackendCredential | null> {
  const saved = await kv.get<string | BackendCredential>(key(p)).catch(() => undefined);
  if (typeof saved === "string") return saved.trim() ? { token: saved.trim() } : null;
  return saved?.token ? saved : null;
}

/** A pasted token stays a string; a sign-in keeps its refresh token and expiry. Null forgets it. */
export async function storeCredential(p: BackendProvider, cred: BackendCredential | string | null): Promise<void> {
  const value = typeof cred === "string" ? cred.trim() : cred;
  if (value) await kv.set(key(p), value);
  else await kv.del(key(p));
  window.dispatchEvent(new Event(BACKEND_TOKEN_EVENT));
}

/** Renew this long before expiry: connecting a new Supabase project polls for minutes with one token. */
const AHEAD_MS = 10 * 60_000;
const due = (c: BackendCredential) => !!c.refreshToken && !!c.expiresAt && c.expiresAt - AHEAD_MS < Date.now();

/**
 * The token to call the provider with ("" when there is none): a sign-in's renewed first when it
 * is close to expiry, a pasted one as it is. A Web Lock keeps two tabs from spending one refresh
 * token (Neon's rotate, and a used one coming back can end the whole sign-in).
 */
export async function freshToken(p: BackendProvider): Promise<string> {
  const cred = await loadCredential(p);
  if (!cred) return "";
  const label = PROVIDER_LABEL[p];
  if (cred.signedIn && !cred.refreshToken && cred.expiresAt && cred.expiresAt < Date.now()) {
    await storeCredential(p, null);
    throw new Error(`The ${label} sign-in expired. Sign in again in Settings.`);
  }
  if (!due(cred)) return cred.token;
  return navigator.locks.request(`noveo-backend-renew-${p}`, async () => {
    const now = await loadCredential(p);
    if (!now || !due(now)) return now?.token ?? "";
    try {
      const next = await (await import("./oauth")).renewSignIn(p, now.refreshToken!);
      await storeCredential(p, { ...now, token: next.accessToken, refreshToken: next.refreshToken ?? now.refreshToken, expiresAt: next.expiresAt });
      return next.accessToken;
    } catch (e) {
      // invalid_grant: the refresh token is spent or revoked, so the card asks again.
      if ((e as { error?: string })?.error === "invalid_grant") {
        await storeCredential(p, null);
        throw new Error(`The ${label} sign-in expired. Sign in again in Settings.`, { cause: e });
      }
      throw new Error(`Couldn't renew the ${label} sign-in. ${messageOf(e)}`, { cause: e });
    }
  });
}
