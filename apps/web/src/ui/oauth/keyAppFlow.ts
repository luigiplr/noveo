// keyApp's sign-in (./keyApp.ts): the popup, the authorize address and the code-for-key trade.
// Loaded on the first sign-in, not with the page.
import { netFetch } from "@/net";
import { challengeOf, jsonOrThrow, popupSignIn, randomSecret, redirectUri, type tokenStore } from "./core";
import type { KeyApp } from "./keyApp";
import type { OAuthProvider } from "./types";

/** The authorize address (exported for the e2e check). */
export async function authorizeUrl(o: KeyApp, state: string, verifier: string) {
  const u = new URL(o.authorize);
  u.searchParams.set("callback_url", o.echoesState ? redirectUri() : `${redirectUri()}?state=${encodeURIComponent(state)}`);
  u.searchParams.set("code_challenge", await challengeOf(verifier));
  u.searchParams.set("code_challenge_method", "S256");
  if (o.echoesState) u.searchParams.set("state", state);
  for (const [k, v] of Object.entries(o.extra ?? {})) u.searchParams.set(k, v);
  return u.href;
}

/** Trades the callback's code for a key (exported for the e2e check of a bad code). */
export async function exchange(o: KeyApp, code: string, verifier: string, signal?: AbortSignal): Promise<string> {
  const r = await netFetch(`${o.api}/auth/keys`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    signal,
    redirect: "manual",
  });
  const body = await jsonOrThrow(r);
  if (typeof body.key !== "string" || !body.key) throw new Error(`${o.label} sent no key.`);
  return body.key;
}

export function start(o: KeyApp, store: ReturnType<typeof tokenStore>): OAuthProvider["start"] {
  return async ({ signal } = {}) => {
    // The window opens first (inside the click); the verifier is made once it has.
    let verifier = "";
    const back = await popupSignIn(async (state) => { verifier = await randomSecret(); return authorizeUrl(o, state, verifier); }, { signal });
    const code = back.get("code");
    if (!code) throw new Error(back.get("error") === "access_denied" ? "Sign-in cancelled." : "No code came back.");
    const key = await exchange(o, code, verifier, signal);
    const who: { account?: string; detail?: string } = (await o.describe?.(key).catch(() => undefined)) ?? {};
    await store.save({ accessToken: key, account: who.account ?? `${o.label} key`, detail: who.detail });
    return store.status();
  };
}
