// Sign in with ChatGPT: the user's own plan, through Codex (libfx's `provider: "codex"`).
// OpenAI's sign-in and Codex refuse requests from web pages, so every request here goes
// through the paired Noveo Relay (src/net.ts relayFirstFetch), or the extension without one.
// With a Relay, the sign-in returns to it on localhost:1455 and finishes by itself.
// The credentials are kept in this browser's IndexedDB and refreshed by libfx (onCredentials).
import type { FxProviderCredentials } from "libfx/browser";
import { completeDeviceSignIn, finishSignIn, startDeviceSignIn, startSignIn, type ChatgptDeviceSignIn, type ChatgptSignIn } from "libfx/chatgpt";
import { relayFirstFetch } from "@/net";
import { relayCallback, relayHealthy } from "@/relay";
import { kv } from "./kv";

const KEY = "chatgpt.credentials";
let cached: FxProviderCredentials | null | undefined;
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
export const onAccountChange = (l: () => void) => (listeners.add(l), () => listeners.delete(l));

export async function loadCredentials(): Promise<FxProviderCredentials | null> {
  if (cached === undefined) cached = (await kv.get<FxProviderCredentials>(KEY)) ?? null;
  return cached;
}
export const signedIn = () => !!cached;

export async function saveCredentials(c: FxProviderCredentials) {
  cached = c;
  await kv.set(KEY, c);
  changed();
}

export async function signOut() {
  cached = null;
  await kv.del(KEY);
  changed();
}

/** Who is signed in, from the access token's claims (OpenAI puts the email and plan there). */
export function account(c: FxProviderCredentials | null | undefined): { email?: string; plan?: string } | null {
  if (!c) return null;
  try {
    const body = c.accessToken.split(".")[1];
    if (!body) return {};
    const claims = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
    const auth = claims["https://api.openai.com/auth"] ?? {};
    const profile = claims["https://api.openai.com/profile"] ?? {};
    return { email: profile.email ?? claims.email, plan: auth.chatgpt_plan_type };
  } catch {
    return {};
  }
}

const net = { fetch: relayFirstFetch };

/** The short code to enter on OpenAI's site. Throws LIBFX_CHATGPT_DEVICE_CODE_UNAVAILABLE when the account doesn't allow it. */
export const startDevice = (): Promise<ChatgptDeviceSignIn> => startDeviceSignIn(net);

/** Waits for the user to enter the code, then keeps the credentials. */
export async function finishDevice(device: ChatgptDeviceSignIn, signal?: AbortSignal) {
  const c = await completeDeviceSignIn(device, { ...net, signal });
  await saveCredentials(c);
  return c;
}

/** The fallback: a sign-in page, after which the user pastes back the address OpenAI opened (localhost:1455, which doesn't load). */
export const startPaste = (): Promise<ChatgptSignIn> => startSignIn();

export async function finishPaste(signIn: ChatgptSignIn, address: string) {
  const c = await finishSignIn(signIn, address, net);
  await saveCredentials(c);
  return c;
}

/** Whether a paired Relay is running, so the sign-in can come back to it (no code, nothing to paste). */
export const relayReady = () => relayHealthy();

/**
 * The browser sign-in through the Relay: opens OpenAI's page, waits for it to come back to
 * localhost:1455 (the Relay answers there), then finishes and keeps the credentials.
 */
export async function signInViaRelay(signal?: AbortSignal, open?: (url: string) => void) {
  const signIn = await startSignIn();
  // `open`: a tab the click already opened (src/ui/signInTab.ts); a new one now may be blocked.
  if (open) open(signIn.url);
  else { const w = window.open(signIn.url, "_blank"); if (w) w.opener = null; }
  const address = await relayCallback(signal);
  if (!address) throw new Error("Pair Noveo Relay in Settings → Network first.");
  return finishPaste(signIn, address);
}

/** Models the plan serves. Codex's list needs a client version; when it can't be read, these are offered. */
const CODEX_MODELS = ["gpt-6.1-sol", "gpt-5.6-luna"];

export async function codexModels(): Promise<string[]> {
  const c = await loadCredentials();
  if (!c) return CODEX_MODELS;
  try {
    const r = await relayFirstFetch("https://chatgpt.com/backend-api/codex/models?client_version=0.99.0", {
      headers: { authorization: `Bearer ${c.accessToken}`, ...(c.accountId ? { "chatgpt-account-id": c.accountId } : {}) },
    });
    if (!r.ok) return CODEX_MODELS;
    const body = await r.json();
    const list: unknown[] = body.models ?? body.data ?? [];
    const ids = list.map((m) => (m as { slug?: string; id?: string }).slug ?? (m as { id?: string }).id).filter((x): x is string => !!x);
    return ids.length ? ids : CODEX_MODELS;
  } catch {
    return CODEX_MODELS;
  }
}
