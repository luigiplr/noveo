// Sign in to a Grok plan through Grok CLI's public OAuth client, using libfx/grok's
// authorization-code flow and native Grok provider. xAI accepts any loopback port: a paired
// Relay catches 127.0.0.1:47836/callback, and the CLI's paste-the-address fallback stays beside
// it. Token exchange and refresh use the extension or Relay (auth.x.ai allows no browser CORS),
// and credentials stay in this browser's IndexedDB. Settings shows the CLI sign-in notice first.
// The sign-in and libfx/grok (./grokFlow.ts) load on first use.
import type { FxProviderCredentials } from "libfx/browser";
import { siX } from "simple-icons";
import { netFetch, relayFirstFetch } from "@/net";
import { kv } from "../kv";
import { jsonOrThrow, lazyStart } from "./core";
import type { OAuthProvider, OAuthStatus } from "./types";

const KEY = "grok.credentials";
const API = "https://cli-chat-proxy.grok.com/v1";
const DEFAULT_MODEL = "grok-build";
const SKEW_MS = 2 * 60_000;

type Stored = { credentials: FxProviderCredentials; account?: string };
let cached: Stored | null | undefined;
let refreshing: Promise<FxProviderCredentials> | undefined;
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

export async function loadCredentials(): Promise<FxProviderCredentials | null> {
  if (cached === undefined) cached = (await kv.get<Stored>(KEY)) ?? null;
  return cached?.credentials ?? null;
}

export async function saveCredentials(credentials: FxProviderCredentials, account?: string) {
  cached = { credentials, account: account ?? cached?.account };
  await kv.set(KEY, cached);
  changed();
}

async function requireCredentials(): Promise<FxProviderCredentials> {
  const credentials = await loadCredentials();
  if (!credentials) throw new Error("Sign in with Grok in Settings first.");
  return credentials;
}

export function status(): OAuthStatus {
  return cached
    ? { signedIn: true, account: cached.account ?? "Grok", detail: "Unofficial sign-in" }
    : { signedIn: false };
}

async function signOut() {
  cached = null;
  await kv.del(KEY);
  changed();
}

/** A fresh token for model discovery and the terminal bridge. libfx refreshes chat turns itself. */
async function freshCredentials(): Promise<FxProviderCredentials> {
  const credentials = await requireCredentials();
  if (!credentials.expiresAt || credentials.expiresAt - SKEW_MS > Date.now()) return credentials;
  if (!credentials.refreshToken) throw new Error("Grok sign-in expired. Sign in again.");
  refreshing ??= flow().then((m) => m.refreshCredentials(credentials, { fetch: relayFirstFetch }))
    .then(async (next) => { await saveCredentials(next); return next; })
    .catch(async (e) => {
      const status = (e as { status?: unknown })?.status;
      if (status === 400 || status === 401) await signOut();
      throw new Error("Grok sign-in expired. Sign in again.", { cause: e });
    })
    .finally(() => { refreshing = undefined; });
  return refreshing;
}

const flow = () => import("./grokFlow");

export const grok: OAuthProvider = {
  id: "oauth-grok",
  label: "Grok",
  logo: { path: siX.path, title: "xAI" },
  flow: "paste",
  pastes: "address",
  note: "Your Grok plan. Unofficial.",
  warning: {
    title: "This Grok sign-in is unofficial",
    points: [
      "It signs in through Grok CLI's OAuth client and calls Grok the way Grok CLI does. xAI didn't give Noveo one.",
      "xAI can revoke the token, limit your account or suspend your Grok access, even if signing in works.",
      "You take responsibility and liability for using it, including if you lose access.",
    ],
    acknowledge: "I understand, and I take responsibility and liability for it.",
    confirm: "Continue to Grok",
    picture: { provider: "xAI", providerMark: siX.path, cli: "Grok CLI", cliMark: siX.path },
  },
  available: () => true,
  status,
  load: async () => (await loadCredentials(), status()),
  onChange: (listener) => (listeners.add(listener), () => { listeners.delete(listener); }),
  start: lazyStart(async () => (await flow()).start),
  signOut,
  baseUrl: API,
  defaultModel: DEFAULT_MODEL,
  token: async () => (await freshCredentials()).accessToken,
  // The fx terminal uses the OpenAI-compatible bridge; chat uses libfx's native Grok provider.
  headers: () => ({ "X-XAI-Token-Auth": "xai-grok-cli" }),
  async models(net = netFetch) {
    const credentials = await freshCredentials();
    const body = await jsonOrThrow(await net(`${API}/models`, {
      headers: {
        authorization: `Bearer ${credentials.accessToken}`,
        "X-XAI-Token-Auth": "xai-grok-cli",
        ...(credentials.accountId ? { "x-userid": credentials.accountId } : {}),
      },
    }));
    const list = (Array.isArray(body?.data) ? body.data : []) as Array<{ id?: unknown; model?: unknown; modelId?: unknown } | null>;
    const ids = [...new Set(list.map((m) => m?.model ?? m?.modelId ?? m?.id).filter((id): id is string => typeof id === "string" && !!id))].sort();
    return ids.length ? ids : [DEFAULT_MODEL];
  },
};
