// What every sign-in shares: the popup and its callback page, the token store, and an
// OAuth 2 client for standard providers. The protocol itself (PKCE, the authorization
// code grant, device flow, refresh, response checks) is oauth4webapi's. Every request is
// the browser's own fetch (src/net.ts netFetch): a provider is offered only when its
// authorize page, token endpoint and API all allow browser requests (CORS).
//
// The popup: the page is cross-origin isolated (COOP same-origin), so once the popup
// goes to the provider's site its window.opener is gone for good, even after it comes
// back to our origin. The callback page (public/oauth/callback.html) therefore answers
// on a BroadcastChannel (same origin, no opener needed), matched here by its `state`.
import type * as OAuthLib from "oauth4webapi";
import { netFetch } from "@/net";
import { kv } from "../kv";
import type { DeviceCode, OAuthProvider, OAuthStatus } from "./types";

// public/oauth/callback.html: the Worker's assets serve it here, and so does the dev server (vite.config.ts).
const CALLBACK_PATH = "/oauth/callback";
const CHANNEL = "v0id-oauth";
export const redirectUri = () => `${location.origin}${CALLBACK_PATH}`;

// oauth4webapi loads on the first sign-in, not with the page.
let lib: Promise<typeof OAuthLib> | undefined;
const oauthLib = () => (lib ??= import("oauth4webapi"));

export const randomSecret = async () => (await oauthLib()).generateRandomCodeVerifier();
export const challengeOf = async (verifier: string) => (await oauthLib()).calculatePKCECodeChallenge(verifier);
export const abortError = () => new DOMException("Sign-in cancelled.", "AbortError");

/**
 * An OAuth error from oauth4webapi (ResponseBodyError, AuthorizationResponseError) or the
 * provider: they carry the RFC 6749 `error` code. Matched by shape, since the classes live in
 * the lazily loaded library (and minified class names can't be relied on).
 */
const oauthError = (e: unknown): { error: string; error_description?: string } | null =>
  e instanceof Error && typeof (e as { error?: unknown }).error === "string" ? (e as unknown as { error: string; error_description?: string }) : null;

/**
 * Opens the sign-in window now (it must run inside the click, before any await, or the
 * browser blocks it), then sends it to the address `url` resolves to and waits for the
 * callback page's reply with this `state`. Resolves with the callback's query fields.
 */
export function popupSignIn(url: (state: string) => Promise<string>, opts: { signal?: AbortSignal; timeoutMs?: number } = {}) {
  return popupFlow(async (w, state) => { w.location.href = await url(state); }, opts);
}

/**
 * popupSignIn with the window's first page up to `go`, for a flow that starts with something
 * other than a link (GitHub's app manifest is a form POST). The same callback and state.
 */
export function popupFlow(go: (w: Window, state: string) => Promise<void>, { signal, timeoutMs = 10 * 60_000 }: { signal?: AbortSignal; timeoutMs?: number } = {}) {
  const w = openSignInWindow();
  if (!w) return Promise.reject(new Error("Allow pop-ups to sign in."));
  return oauthLib().then((o) => waitForCallback(w, o.generateRandomState(), go, signal, timeoutMs), (e) => { try { w.close(); } catch {} throw e; });
}

/**
 * The sign-in window, opened blank. Call it inside the click, before any await, or the browser
 * blocks it. Every OAuth popup goes through here, so they share one window.
 */
export function openSignInWindow(): Window | null {
  const w = held;
  held = null;
  if (w && !w.closed) return w;
  return window.open("about:blank", "v0id-sign-in", "popup,width=520,height=720");
}

/** A window opened inside the click while the flow's code was still loading (lazyStart). */
let held: Window | null = null;

/**
 * A provider's start() whose code loads on first use (`load`), so the sign-ins don't load with
 * the page. A popup flow's window still has to open inside the click: while the code loads, it
 * opens here and is held, and the flow's own openSignInWindow() takes it.
 */
export function lazyStart(load: () => Promise<OAuthProvider["start"]>, popup = false): OAuthProvider["start"] {
  let start: OAuthProvider["start"] | undefined;
  return (options) => {
    if (start) return start(options);
    const w = popup ? (held = openSignInWindow()) : null;
    return load()
      .then((s) => {
        start = s;
        // Cancelled while it loaded: stop here (the finally below closes the window).
        if (options?.signal?.aborted) throw abortError();
        return s(options);
      })
      .finally(() => {
        // Not taken (the flow failed before it opened one): don't leave it standing.
        if (w && held === w) { held = null; try { w.close(); } catch {} }
      });
  };
}

/**
 * Calls `onBack` once the visitor is back in this tab while a sign-in window is out: they
 * closed it, or left it. `w.closed` can't say which: the page is cross-origin isolated (COOP
 * same-origin), so once the window goes to the provider this tab loses it and `closed` reads
 * true while it's still open. Focus coming back (or a click here), and staying a moment, is the signal left. The
 * wait also lets a callback that is closing its own window arrive first. Returns a stop function.
 */
export function onSignInWindowLeft(onBack: () => void, graceMs = 1500): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (document.hasFocus() && document.visibilityState === "visible") { stop(); onBack(); } }, graceMs);
  };
  // Closing the window can hand focus to another browser window instead of this one; then a click
  // here, or the tab showing again, is the sign they're back.
  const stop = () => {
    clearTimeout(timer);
    window.removeEventListener("focus", check);
    document.removeEventListener("pointerdown", check, true);
    document.removeEventListener("visibilitychange", check);
  };
  window.addEventListener("focus", check);
  document.addEventListener("pointerdown", check, true);
  document.addEventListener("visibilitychange", check);
  return stop;
}

function waitForCallback(w: Window, state: string, go: (w: Window, state: string) => Promise<void>, signal: AbortSignal | undefined, timeoutMs: number) {
  return new Promise<URLSearchParams>((resolve, reject) => {
    const ch = new BroadcastChannel(CHANNEL);
    const done = (fn: () => void) => {
      ch.close();
      clearTimeout(timer);
      stopWatching();
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => done(() => { try { w.close(); } catch {} reject(abortError()); });
    const timer = setTimeout(() => done(() => reject(new Error("Sign-in timed out."))), timeoutMs);
    // Closed or left behind: settle as cancelled, so the button that started it works again.
    const stopWatching = onSignInWindowLeft(onAbort);
    // Cancelled while oauth4webapi loaded: an aborted signal never fires again.
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener("abort", onAbort);
    ch.onmessage = (e) => {
      const p = e.data as Record<string, string> | null;
      if (!p || p.state !== state) return;
      done(() => resolve(new URLSearchParams(p)));
    };
    go(w, state).catch((e: unknown) => done(() => { try { w.close(); } catch {} reject(e instanceof Error ? e : new Error(String(e))); }));
  });
}

/** A short message for an OAuth error from oauth4webapi or the provider. */
export function messageOf(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Sign-in cancelled.";
  const o = oauthError(e);
  if (o) return o.error === "access_denied" ? "Sign-in cancelled." : o.error_description || o.error;
  return (e as Error)?.message ?? String(e);
}

// oxlint-disable-next-line typescript/no-explicit-any -- untrusted JSON handed to callers, which each read their fields defensively
export async function jsonOrThrow(r: Response): Promise<any> {
  const text = await r.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch {}
  if (!r.ok) {
    const b = body as { error_description?: unknown; error?: unknown; message?: unknown } | null;
    const msg = b?.error_description ?? (b?.error as { message?: unknown } | undefined)?.message ?? (typeof b?.error === "string" ? b.error : null) ?? b?.message ?? `HTTP ${r.status}`;
    throw Object.assign(new Error(String(msg)), { status: r.status, body, ...(typeof b?.error === "string" ? { error: b.error } : {}) });
  }
  return body ?? {};
}

// --- tokens -----------------------------------------------------------------------------

export type Tokens = {
  accessToken: string;
  refreshToken?: string;
  /** Milliseconds since the epoch. */
  expiresAt?: number;
  /** OpenAI's dynamic client issues this in the callback; its refresh grant needs it. */
  clientId?: string;
  account?: string;
  detail?: string;
  /** Headers this sign-in's API calls need besides the token (Mistral's workspace). */
  headers?: Record<string, string>;
};

const SKEW_MS = 2 * 60_000;

/**
 * One provider's tokens in this browser's IndexedDB (key `oauth.<id>`), never in
 * localStorage, the guest disk or the log. `refresh` renews an expiring access token.
 */
export function tokenStore(id: string, refresh?: (t: Tokens) => Promise<Tokens>) {
  const KEY = `oauth.${id}`;
  let cached: Tokens | null | undefined;
  let refreshing: Promise<Tokens> | undefined;
  const listeners = new Set<() => void>();
  const changed = () => { for (const l of listeners) l(); };

  const store = {
    async load(): Promise<Tokens | null> {
      if (cached === undefined) cached = (await kv.get<Tokens>(KEY)) ?? null;
      return cached;
    },
    status: (): OAuthStatus => (cached ? { signedIn: true, account: cached.account, detail: cached.detail } : { signedIn: false }),
    /** What load() read, without waiting: null before it or when signed out. */
    current: (): Tokens | null => cached ?? null,
    async save(t: Tokens) {
      cached = t;
      await kv.set(KEY, t);
      changed();
    },
    async clear() {
      cached = null;
      await kv.del(KEY);
      changed();
    },
    onChange: (l: () => void) => (listeners.add(l), () => { listeners.delete(l); }),
    /** A usable access token: refreshed once when it is within two minutes of expiry. */
    async token(label: string): Promise<string> {
      const t = await store.load();
      if (!t) throw new Error(`Sign in to ${label} in Settings first.`);
      if (!t.expiresAt || t.expiresAt - SKEW_MS > Date.now()) return t.accessToken;
      if (!refresh || !t.refreshToken) {
        await store.clear();
        throw new Error(`${label} sign-in expired. Sign in again.`);
      }
      refreshing ??= refresh(t)
        .then(async (next) => { await store.save(next); return next; })
        .catch(async (e) => {
          // invalid_grant: the refresh token is spent or revoked. Sign out, so Settings asks again.
          if (oauthError(e)?.error === "invalid_grant") await store.clear();
          throw new Error(`${label} sign-in expired. Sign in again.`);
        })
        .finally(() => { refreshing = undefined; });
      return (await refreshing).accessToken;
    },
  };
  return store;
}

// --- a standard OAuth 2 provider (RFC 6749 + PKCE, RFC 8628 device flow) -------------------

export type OAuthServer = OAuthLib.AuthorizationServer;

/** Tokens from a token endpoint response, keeping what it leaves out (a rotated-out refresh token, the account). */
const tokensOf = (r: OAuthLib.TokenEndpointResponse, keep?: Partial<Tokens>): Tokens => ({
  accessToken: r.access_token,
  refreshToken: r.refresh_token ?? keep?.refreshToken,
  ...(typeof r.expires_in === "number" ? { expiresAt: Date.now() + r.expires_in * 1000 } : {}),
  account: keep?.account,
  detail: keep?.detail,
  headers: keep?.headers,
});

/** A public client (no secret) of one authorization server. `redirect`: where its sign-in returns (this page's callback by default). */
export function publicClient(as: OAuthServer, clientId: () => string, { fetch: send, redirect = redirectUri }: { fetch?: typeof fetch; redirect?: () => string } = {}) {
  const client = () => ({ client_id: clientId() }) satisfies OAuthLib.Client;
  /** The library, no client authentication (a public client), and its requests: the browser's fetch (netFetch names a blocked one). */
  const setup = async () => {
    const oauth = await oauthLib();
    return { oauth, auth: oauth.None(), net: { [oauth.customFetch]: send ?? netFetch } as const };
  };

  /** The refresh grant's whole answer, for a provider that keeps more than an access token (Mistral's ID token). */
  const refreshGrant = async (refreshToken: string) => {
    const { oauth, auth, net } = await setup();
    const r = await oauth.refreshTokenGrantRequest(as, client(), auth, refreshToken, net);
    const t = await oauth.processRefreshTokenResponse(as, client(), r);
    return { response: t, claims: oauth.getValidatedIdTokenClaims(t) };
  };

  return {
    /** The authorize address for a code grant with PKCE (also used by the e2e check). */
    async authorizeUrl(state: string, verifier: string, scope: string, extra: Record<string, string> = {}) {
      const u = new URL(as.authorization_endpoint!);
      for (const [k, v] of Object.entries({
        response_type: "code",
        client_id: clientId(),
        redirect_uri: redirect(),
        scope,
        state,
        code_challenge: await challengeOf(verifier),
        code_challenge_method: "S256",
        ...extra,
      })) if (v) u.searchParams.set(k, v);
      return u.href;
    },

    /** Popup, then the code grant. Call from a click. */
    async popup(scope: string, { signal, extra }: { signal?: AbortSignal; extra?: Record<string, string> } = {}) {
      // The window opens first (inside the click); the verifier is made once it has.
      let sent = "", verifier = "";
      const back = await popupSignIn(async (state) => { sent = state; verifier = await randomSecret(); return this.authorizeUrl(state, verifier, scope, extra); }, { signal });
      return this.finish(back, sent, verifier, signal);
    },

    /** The callback's fields, checked against the `state` that was sent, then the code grant. */
    async finish(back: URLSearchParams, state: string, verifier: string, signal?: AbortSignal) {
      const { oauth } = await setup();
      return this.exchange(oauth.validateAuthResponse(as, client(), back, state), verifier, signal);
    },

    /** The code grant (exported for the e2e check of a bad code). */
    async exchange(params: URLSearchParams, verifier: string, signal?: AbortSignal) {
      const { oauth, auth, net } = await setup();
      const r = await oauth.authorizationCodeGrantRequest(as, client(), auth, params, redirect(), verifier, { ...net, signal });
      const t = await oauth.processAuthorizationCodeResponse(as, client(), r);
      return { tokens: tokensOf(t), claims: oauth.getValidatedIdTokenClaims(t) };
    },

    /** RFC 8628: shows the code through onDeviceCode, then polls until the user enters it. `params`: more fields for the first request (an audience). */
    async device(scope: string, { signal, onDeviceCode, params }: { signal?: AbortSignal; onDeviceCode?: (c: DeviceCode) => void; params?: Record<string, string> } = {}) {
      const { oauth, auth, net } = await setup();
      const r = await oauth.deviceAuthorizationRequest(as, client(), auth, { scope, ...params }, { ...net, signal });
      const d = await oauth.processDeviceAuthorizationResponse(as, client(), r);
      const expiresAt = Date.now() + d.expires_in * 1000;
      onDeviceCode?.({ userCode: d.user_code, verificationUrl: d.verification_uri_complete ?? d.verification_uri, expiresAt });
      let interval = (d.interval ?? 5) * 1000;
      for (;;) {
        await sleep(interval, signal);
        if (Date.now() > expiresAt) throw new Error("Code expired. Try again.");
        try {
          const g = await oauth.deviceCodeGrantRequest(as, client(), auth, d.device_code, { ...net, signal });
          const t = await oauth.processDeviceCodeResponse(as, client(), g);
          return { tokens: tokensOf(t), claims: oauth.getValidatedIdTokenClaims(t), response: t };
        } catch (e) {
          if (oauthError(e)?.error === "authorization_pending") continue;
          if (oauthError(e)?.error === "slow_down") { interval += 5000; continue; }
          throw e;
        }
      }
    },

    /** The refresh grant, for tokenStore. */
    async refresh(t: Tokens): Promise<Tokens> {
      return tokensOf((await refreshGrant(t.refreshToken!)).response, t);
    },

    refreshGrant,
  };
}

/** Waits `ms`, or rejects with an AbortError when `signal` aborts. */
export async function sleep(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(abortError()); }, { once: true });
  });
}

/** `{data: [{id}]}` from an OpenAI-style model list, sorted and de-duplicated. */
export const modelIds = (body: unknown): string[] => {
  const b = body as { data?: unknown; models?: unknown } | null | undefined;
  const list = (b?.data ?? b?.models ?? []) as Array<{ id?: string } | null | undefined>;
  return [...new Set(list.map((m) => m?.id).filter((id): id is string => Boolean(id)))].sort();
};
