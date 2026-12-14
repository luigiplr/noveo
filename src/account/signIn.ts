// Every way into a Noveo account, and what Settings › Noveo does with one. OAuth runs in a
// popup (src/ui/oauth/core.ts popupSignIn): a redirect would reload the tab and stop Linux.
import { abortError, popupSignIn, randomSecret } from "@/ui/oauth/core";
import { adoptTokens, authorizeUrl, installationId } from "@/ui/oauth/openai";
import { updateSettings } from "@/ui/factory";
import { configFor, saveProviderConfig } from "@/ui/settings";
import { authClient, must } from "./client";
import { clearSession, signedIn } from "./session";

export type SocialId = "github" | "google";

/** Better Auth's callback ends on our callback page, which hands `state` back on the channel. */
const back = (state: string) => `/oauth/callback?account=1&state=${encodeURIComponent(state)}`;

function failIf(params: URLSearchParams) {
  const e = params.get("error");
  if (!e) return;
  if (e === "access_denied") throw new Error("Sign-in cancelled.");
  if (e === "account_not_linked") throw new Error("That email already signs in another way. Use that one, then connect this in Settings.");
  throw new Error(params.get("error_description") || "Sign-in didn't finish. Try again.");
}

/** GitHub or Google: signs in, or (signed in already, `link`) adds it to this account. */
export async function signInSocial(provider: SocialId, { link = false, signal }: { link?: boolean; signal?: AbortSignal } = {}) {
  const c = await authClient();
  const params = await popupSignIn(async (state) => {
    const opts = { provider, callbackURL: back(state), errorCallbackURL: back(state), disableRedirect: true };
    const data = must(link ? await c.linkSocial(opts) : await c.signIn.social(opts)) as { url?: string };
    if (!data?.url) throw new Error("Sign-in didn't start. Try again.");
    return data.url;
  }, { signal });
  failIf(params);
  return signedIn();
}

/**
 * ChatGPT: the popup gets OpenAI's code, our Worker trades it (worker/auth/chatgpt.ts). The
 * result can also become this browser's ChatGPT sign-in for the agent (`useForAgent`).
 */
export async function signInChatGPT({ signal }: { signal?: AbortSignal } = {}) {
  let verifier = "";
  const params = await popupSignIn(async (state) => {
    verifier = await randomSecret();
    return authorizeUrl(state, verifier, await randomSecret(), await installationId());
  }, { signal });
  failIf(params);
  const code = params.get("code"), clientId = params.get("client_id");
  if (!code || !clientId) throw new Error("OpenAI sent no sign-in code. Try again.");
  const r = await fetch("/api/auth/sign-in/chatgpt", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, clientId, codeVerifier: verifier }),
    signal,
  });
  const body = (await r.json().catch(() => null)) as { tokens?: unknown; message?: string } | null;
  if (!r.ok) throw new Error(body?.message || "ChatGPT sign-in didn't finish. Try again.");
  const user = await signedIn();
  // Also this browser's ChatGPT sign-in for the agent, and the model source.
  const useForAgent = async () => {
    await adoptTokens(body?.tokens, clientId);
    const next = configFor("oauth-openai");
    updateSettings(next);
    saveProviderConfig(next);
  };
  return { user, useForAgent };
}

export async function sendEmailCode(email: string) {
  const c = await authClient();
  must(await c.emailOtp.sendVerificationOtp({ email: email.trim().toLowerCase(), type: "sign-in" }));
}

export async function verifyEmailCode(email: string, otp: string) {
  const c = await authClient();
  must(await c.signIn.emailOtp({ email: email.trim().toLowerCase(), otp }));
  return signedIn();
}

/** Closing the browser's passkey prompt is a cancel, like closing a popup: no error to show. */
function quietCancel<T>(res: Parameters<typeof must<T>>[0] & { error: { code?: string } | null }) {
  const code = res.error?.code;
  if (code === "AUTH_CANCELLED" || code === "REGISTRATION_CANCELLED") throw abortError();
  return must(res);
}

export async function signInPasskey() {
  const c = await authClient();
  quietCancel(await c.signIn.passkey());
  return signedIn();
}

export async function addPasskey() {
  const c = await authClient();
  quietCancel(await c.passkey.addPasskey({ name: deviceName() }));
}

export type PasskeyRow = { id: string; name?: string | null; createdAt?: string | Date | null };
export async function listPasskeys(): Promise<PasskeyRow[]> {
  const c = await authClient();
  return (must(await c.passkey.listUserPasskeys()) as PasskeyRow[] | null) ?? [];
}

export async function removePasskey(id: string) {
  const c = await authClient();
  must(await c.passkey.deletePasskey({ id }));
}

export type LinkedAccount = { providerId: string; accountId: string };
export async function listLinked(): Promise<LinkedAccount[]> {
  const c = await authClient();
  return ((must(await c.listAccounts()) as LinkedAccount[] | null) ?? []).map((a) => ({ providerId: a.providerId, accountId: a.accountId }));
}

export async function unlink(accountId: string) {
  const c = await authClient();
  must(await c.unlinkAccount({ accountId }));
}

export async function signOut() {
  const c = await authClient();
  await c.signOut().catch(() => null);
  clearSession();
}

export async function deleteAccount() {
  const c = await authClient();
  must(await c.deleteUser());
  clearSession();
}

/** "MacBook · Chrome": a passkey's name, so the list in Settings says which device it is. */
function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Mac/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "This device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${os} · ${browser}`;
}
