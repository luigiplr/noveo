// The Grok sign-in's flow (./grok.ts): libfx/grok's paste-the-address sign-in, with a paired
// Relay catching the loopback callback, and its refresh. Loaded on first use.
import { finishSignIn, startSignIn } from "libfx/grok";
import { relayFirstFetch } from "@/net";
import { relayCallback, relayCallbacks } from "@/relay";
import { messageOf } from "./core";
import { saveCredentials, status } from "./grok";
import type { OAuthProvider } from "./types";

export { refreshCredentials } from "libfx/grok";

const CALLBACK = "http://127.0.0.1:47836/callback";

/** The account name, when xAI's userinfo has one. A missing name doesn't undo a finished sign-in. */
async function accountName(accessToken: string, signal?: AbortSignal): Promise<string | undefined> {
  try {
    const response = await relayFirstFetch("https://auth.x.ai/oauth2/userinfo", {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }, signal,
    });
    if (!response.ok) return undefined;
    const body = await response.json() as { email?: unknown; name?: unknown; preferred_username?: unknown };
    const name = body.email ?? body.preferred_username ?? body.name;
    return typeof name === "string" && name ? name : undefined;
  } catch {
    return undefined;
  }
}

export const start: OAuthProvider["start"] = async ({ signal, onPaste } = {}) => {
  try {
    if (!onPaste) throw new Error("This sign-in needs the address prompt.");
    const initial = await startSignIn();
    // libfx picks a random loopback port. Use the one the paired Relay already listens on;
    // xAI's loopback redirect is port-agnostic, as it is for Grok CLI itself.
    const url = new URL(initial.url);
    url.searchParams.set("redirect_uri", CALLBACK);
    const signIn = { ...initial, url: url.href, redirectUri: CALLBACK };
    const relayWait = new AbortController();
    signal?.addEventListener("abort", () => relayWait.abort(), { once: true });
    const never = new Promise<string>(() => {});
    const fromRelay = (await relayCallbacks()).includes(47836)
      ? relayCallback(relayWait.signal, 47836).then((address) => address ?? never, () => never)
      : never;
    const address = await Promise.race([
      fromRelay,
      onPaste({
        url: signIn.url,
        message: "Sign in at xAI. It then opens a page that doesn't load: copy that page's address and paste it here.",
        placeholder: "http://127.0.0.1:47836/callback?code=…",
      }),
    ]).finally(() => relayWait.abort());
    const credentials = await finishSignIn(signIn, address, { fetch: relayFirstFetch, signal });
    await saveCredentials(credentials);
    const account = await accountName(credentials.accessToken, signal);
    if (account) await saveCredentials(credentials, account);
    return status();
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error(messageOf(e), { cause: e });
  }
};
