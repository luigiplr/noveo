// Sign in to Kimi Code the way Kimi CLI does (MoonshotAI/kimi-cli, src/kimi_cli/auth/oauth.py):
// an unofficial, opt-in sign-in with Kimi CLI's public client, never the default. A device flow at
// auth.kimi.com, then Kimi Code's own API (api.kimi.com/coding/v1, the subscription endpoint, not
// api.moonshot.ai's) with the CLI's User-Agent and X-Msh-* headers on every call, as llm.py's
// _kimi_default_headers sends them. That API allows no browser requests, and auth.kimi.com allows
// only plain ones (the X-Msh-* headers fail its preflight; checked 2026-12-14), so everything goes
// through the extension or the paired Relay (modelNetwork.ts relayRequired).
//
// The device flow is written out here rather than through oauth4webapi (core.ts publicClient):
// Kimi's device answer may leave out verification_uri, which oauth4webapi requires (kimi-cli reads
// it as optional), and every request carries the X-Msh-* headers.
import { siKimi } from "simple-icons";
import { relayedFetch } from "@/net";
import { kv } from "../kv";
import { jsonOrThrow, messageOf, modelIds, sleep, tokenStore, type Tokens } from "./core";
import type { DeviceCode, OAuthProvider } from "./types";

/** Kimi CLI's client (oauth.py KIMI_CODE_CLIENT_ID). */
const KIMI_CLI_CLIENT_ID = "17e5f671-d194-4dfb-9706-5516cb48c098";
const AUTH = "https://auth.kimi.com/api/oauth";
const API = "https://api.kimi.com/coding/v1";
/** The Kimi CLI release whose headers these follow. */
const KIMI_CLI_VERSION = "1.52.0";
const DEVICE_KEY = "oauth.kimi.device";

// Kimi CLI keeps a random id per install (oauth.py get_device_id); this browser keeps its own.
let deviceId = "";
async function device(): Promise<string> {
  if (deviceId) return deviceId;
  const saved = await kv.get<string>(DEVICE_KEY);
  if (saved) return (deviceId = saved);
  deviceId = crypto.randomUUID().replaceAll("-", "");
  await kv.set(DEVICE_KEY, deviceId);
  return deviceId;
}

/** oauth.py _common_headers and llm.py's User-Agent, naming this browser rather than a machine. */
const kimiHeaders = (): Record<string, string> => ({
  "user-agent": `KimiCLI/${KIMI_CLI_VERSION}`,
  "x-msh-platform": "kimi_cli",
  "x-msh-version": KIMI_CLI_VERSION,
  "x-msh-device-name": "Noveo",
  "x-msh-device-model": "Web browser",
  "x-msh-os-version": "unknown",
  "x-msh-device-id": deviceId,
});

/** A form POST to auth.kimi.com with Kimi CLI's headers. */
async function post(path: string, fields: Record<string, string>, signal?: AbortSignal) {
  await device();
  return relayedFetch(`${AUTH}/${path}`, {
    method: "POST",
    headers: { ...kimiHeaders(), accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: KIMI_CLI_CLIENT_ID, ...fields }),
    signal,
  });
}

function tokensOf(body: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } | null | undefined, keep?: Tokens): Tokens {
  if (!body || typeof body.access_token !== "string" || !body.access_token || typeof body.refresh_token !== "string" || typeof body.expires_in !== "number" || !Number.isFinite(body.expires_in))
    throw new Error("Kimi sent an incomplete token response.");
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: Date.now() + body.expires_in * 1000, account: keep?.account ?? "Kimi Code", detail: "Unofficial sign-in" };
}

const store = tokenStore("kimi", async (old) => {
  const r = await post("token", { grant_type: "refresh_token", refresh_token: old.refreshToken! });
  // A refused refresh token: signed out, as tokenStore does for invalid_grant.
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("Kimi sign-in expired."), { error: "invalid_grant" });
  return tokensOf(await jsonOrThrow(r), old);
});

/** RFC 8628 as Kimi CLI runs it: the code through onDeviceCode, then a poll until it is entered. */
async function deviceSignIn(signal: AbortSignal | undefined, onDeviceCode: ((c: DeviceCode) => void) | undefined) {
  const d = await jsonOrThrow(await post("device_authorization", {}, signal));
  const url = typeof d.verification_uri_complete === "string" ? d.verification_uri_complete : typeof d.verification_uri === "string" ? d.verification_uri : "";
  if (typeof d.device_code !== "string" || typeof d.user_code !== "string" || !url.startsWith("https://")) throw new Error("Kimi sent an incomplete sign-in code.");
  const expiresAt = Date.now() + (Number(d.expires_in) > 0 ? Number(d.expires_in) : 900) * 1000;
  onDeviceCode?.({ userCode: d.user_code, verificationUrl: url, expiresAt });
  let interval = Math.max(Number(d.interval) || 5, 1) * 1000;
  for (;;) {
    await sleep(interval, signal);
    if (Date.now() > expiresAt) throw new Error("Code expired. Try again.");
    const r = await post("token", { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: d.device_code }, signal);
    if (r.ok) return tokensOf(await jsonOrThrow(r));
    if (r.status >= 500) throw new Error(`Kimi answered ${r.status}. Try again.`);
    const body = (await r.json().catch(() => null)) as { error?: unknown; error_description?: unknown } | null;
    if (body?.error === "authorization_pending") continue;
    if (body?.error === "slow_down") { interval += 5000; continue; }
    if (body?.error === "expired_token") throw new Error("Code expired. Try again.");
    throw Object.assign(new Error(String(body?.error_description || body?.error || `HTTP ${r.status}`)), typeof body?.error === "string" ? { error: body.error } : {});
  }
}

export const kimi: OAuthProvider = {
  id: "oauth-kimi",
  label: "Kimi",
  logo: { path: siKimi.path, title: siKimi.title },
  flow: "device",
  note: "Kimi Code plan. Unofficial.",
  warning: {
    title: "Sign in the way Kimi CLI does",
    points: [
      "It uses the sign-in of Kimi CLI, Moonshot's coding agent, and calls Kimi Code the same way. Moonshot hasn't given Noveo a sign-in of its own.",
      "Moonshot could revoke the token at any time. An API key avoids that.",
      "The token can use your Kimi Code plan. It stays in this browser.",
    ],
    acknowledge: "By continuing, you take responsibility and liability for using it.",
    confirm: "Continue to Kimi",
    notice: true,
    picture: { provider: "Kimi", providerMark: siKimi.path, cli: "Kimi CLI", cliMark: siKimi.path },
  },
  available: () => true,
  status: store.status,
  load: async () => (await Promise.all([store.load(), device()]), store.status()),
  onChange: store.onChange,
  async start({ signal, onDeviceCode } = {}) {
    try {
      await store.save(await deviceSignIn(signal, onDeviceCode));
      return store.status();
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new Error(messageOf(e), { cause: e });
    }
  },
  signOut: () => store.clear(),
  baseUrl: API,
  defaultModel: "kimi-for-coding",
  token: () => store.token("Kimi"),
  headers: kimiHeaders,
  async models(net = relayedFetch) {
    const token = await store.token("Kimi");
    await device();
    return modelIds(await jsonOrThrow(await net(`${API}/models`, { headers: { ...kimiHeaders(), authorization: `Bearer ${token}` } })));
  },
};
