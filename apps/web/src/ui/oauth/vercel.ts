// Sign in with Vercel, as `fx login` does (fx's src/core/auth/oauth_session.zig): Vercel's
// OAuth device flow (RFC 8628) with fx's own public client and scope `openid offline_access`.
// Model calls go to AI Gateway with the login's access token in place of an AI Gateway key,
// billed to the person's Vercel team, as in the fx CLI. Vercel's device and token endpoints
// allow CORS (checked 2026-12-13), so it all runs in the tab.
//
// One click: the window opens inside the click, and goes to Vercel's page with the code already
// in it (verification_uri_complete) as soon as Vercel hands one out; the tab polls for the token.
import { siVercel } from "simple-icons";
import { netFetch } from "@/net";
import { abortError, jsonOrThrow, messageOf, modelIds, onSignInWindowLeft, openSignInWindow, publicClient, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

/** fx's OAuth client (oauth_session.zig default_client_id), the one `fx login` uses. */
const FX_CLIENT_ID = "cl_zzh5hiOZbwJ9bfqEcYqPIJv3TaPaEYL0";
const SCOPE = "openid offline_access";
const GATEWAY = "https://ai-gateway.vercel.sh/v1";

// https://vercel.com/.well-known/openid-configuration
const client = publicClient(
  {
    issuer: "https://vercel.com",
    device_authorization_endpoint: "https://api.vercel.com/login/oauth/device-authorization",
    token_endpoint: "https://api.vercel.com/login/oauth/token",
    revocation_endpoint: "https://api.vercel.com/login/oauth/token/revoke",
  },
  () => FX_CLIENT_ID,
);

const store = tokenStore("vercel", (t) => client.refresh(t));

export const vercel: OAuthProvider = {
  id: "oauth-vercel",
  label: "Vercel",
  logo: { path: siVercel.path, title: siVercel.title },
  flow: "popup",
  note: "AI Gateway, billed to your Vercel team.",
  available: () => true,
  status: store.status,
  load: async () => (await store.load(), store.status()),
  onChange: store.onChange,
  async start({ signal, onDeviceCode } = {}) {
    // Inside the click, before any await, or the browser blocks the window.
    const w = openSignInWindow();
    // Closing the window (or leaving it) cancels, as in every popup sign-in (core.ts).
    const left = new AbortController();
    const stopWatching = onSignInWindowLeft(() => left.abort(abortError()));
    try {
      const { tokens, claims } = await client.device(SCOPE, {
        signal: signal ? AbortSignal.any([signal, left.signal]) : left.signal,
        onDeviceCode: (code) => {
          onDeviceCode?.(code);
          if (w && !w.closed) w.location.href = code.verificationUrl;
        },
      });
      const who = (claims?.email ?? claims?.preferred_username ?? claims?.name) as string | undefined;
      await store.save({ ...tokens, account: who ?? "Vercel", detail: "AI Gateway" });
      try { w?.close(); } catch {}
      return store.status();
    } catch (e) {
      try { w?.close(); } catch {}
      if ((e as Error)?.name === "AbortError") throw e;
      if (signal?.aborted || left.signal.aborted) throw abortError();
      throw new Error(messageOf(e), { cause: e });
    } finally {
      stopWatching();
    }
  },
  async signOut() {
    const t = await store.load();
    await store.clear();
    // Revoke the refresh token as fx logout does; a failure still leaves this tab signed out.
    if (t?.refreshToken) {
      void fetch("https://api.vercel.com/login/oauth/token/revoke", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: FX_CLIENT_ID, token: t.refreshToken, token_type_hint: "refresh_token" }),
      }).catch(() => {});
    }
  },
  baseUrl: GATEWAY,
  defaultModel: "anthropic/claude-sonnet-5.5",
  token: () => store.token("Vercel"),
  headers: () => ({}),
  async models(net = netFetch) {
    return modelIds(await jsonOrThrow(await net(`${GATEWAY}/models`)));
  },
};
