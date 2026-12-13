// Sign in with OpenRouter (https://openrouter.ai/docs/guides/overview/auth/oauth): its own
// PKCE flow for apps, no registration. The user gets a key on their own account, under
// the label "Noveo", with the limit and expiry they choose on OpenRouter's consent page.
import { siOpenrouter } from "simple-icons";
import { netFetch } from "@/net";
import { jsonOrThrow } from "./core";
import { keyApp } from "./keyApp";

const API = "https://openrouter.ai/api/v1";

export const { provider: openrouter, authorizeUrl, exchange } = keyApp({
  id: "oauth-openrouter",
  label: "OpenRouter",
  logo: { path: siOpenrouter.path, title: siOpenrouter.title },
  note: "Uses your OpenRouter credits.",
  authorize: "https://openrouter.ai/auth",
  api: API,
  defaultModel: "anthropic/claude-sonnet-5.5",
  echoesState: true,
  extra: { key_label: "Noveo" },
  // https://openrouter.ai/docs/api-reference/overview: app attribution.
  headers: () => ({ "http-referer": location.origin, "x-title": "Noveo" }),
  async describe(key) {
    const d = (await jsonOrThrow(await netFetch(`${API}/key`, { headers: { authorization: `Bearer ${key}` } })))?.data ?? {};
    return { account: d.label || undefined, detail: typeof d.limit_remaining === "number" ? `$${d.limit_remaining.toFixed(2)} left` : undefined };
  },
});
