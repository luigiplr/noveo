// The Kimi sign-in's flow (./kimi.ts): Kimi CLI's device flow and refresh at auth.kimi.com,
// through the extension or the paired Relay. Loaded on first use.
import { relayedFetch } from "@/net";
import { jsonOrThrow, messageOf, sleep, type Tokens } from "./core";
import { device, kimiHeaders, store } from "./kimi";
import type { DeviceCode, OAuthProvider } from "./types";

/** Kimi CLI's client (oauth.py KIMI_CODE_CLIENT_ID). */
const KIMI_CLI_CLIENT_ID = "17e5f671-d194-4dfb-9706-5516cb48c098";
const AUTH = "https://auth.kimi.com/api/oauth";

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

/** The refresh grant, for the token store. */
export async function refresh(old: Tokens): Promise<Tokens> {
  const r = await post("token", { grant_type: "refresh_token", refresh_token: old.refreshToken! });
  // A refused refresh token: signed out, as tokenStore does for invalid_grant.
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("Kimi sign-in expired."), { error: "invalid_grant" });
  return tokensOf(await jsonOrThrow(r), old);
}

export const start: OAuthProvider["start"] = async ({ signal, onDeviceCode } = {}) => {
  try {
    await store.save(await deviceSignIn(signal, onDeviceCode));
    return store.status();
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new Error(messageOf(e), { cause: e });
  }
};
