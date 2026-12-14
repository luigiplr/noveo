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
// it as optional), and every request carries the X-Msh-* headers. The sign-in and refresh
// (./kimiFlow.ts) load on first use.
import { siKimi } from "simple-icons";
import { relayedFetch } from "@/net";
import { kv } from "../kv";
import { jsonOrThrow, lazyStart, modelIds, tokenStore } from "./core";
import type { OAuthProvider } from "./types";

const API = "https://api.kimi.com/coding/v1";
/** The Kimi CLI release whose headers these follow. */
const KIMI_CLI_VERSION = "1.52.0";
const DEVICE_KEY = "oauth.kimi.device";

// Kimi CLI keeps a random id per install (oauth.py get_device_id); this browser keeps its own.
let deviceId = "";
export async function device(): Promise<string> {
  if (deviceId) return deviceId;
  const saved = await kv.get<string>(DEVICE_KEY);
  if (saved) return (deviceId = saved);
  deviceId = crypto.randomUUID().replaceAll("-", "");
  await kv.set(DEVICE_KEY, deviceId);
  return deviceId;
}

/** oauth.py _common_headers and llm.py's User-Agent, naming this browser rather than a machine. */
export const kimiHeaders = (): Record<string, string> => ({
  "user-agent": `KimiCLI/${KIMI_CLI_VERSION}`,
  "x-msh-platform": "kimi_cli",
  "x-msh-version": KIMI_CLI_VERSION,
  "x-msh-device-name": "Noveo",
  "x-msh-device-model": "Web browser",
  "x-msh-os-version": "unknown",
  "x-msh-device-id": deviceId,
});

const flow = () => import("./kimiFlow");
export const store = tokenStore("kimi", async (old) => (await flow()).refresh(old));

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
  start: lazyStart(async () => (await flow()).start),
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
