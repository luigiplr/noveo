// The AI providers page lists providers by who runs them. One lab can be reached more than one
// way (Anthropic and OpenAI by a sign-in or an API key); each way is its own source, saved and
// listed in the model menu on its own, and the page shows them side by side under the lab.
import type { Preset, PresetId } from "./settings";

export type Way = "signin" | "key" | "server";
export type Brand = { id: string; label: string; ways: Array<{ way: Way; preset: PresetId }> };

/** Sign-ins that belong to a lab with an API-key source of its own. */
const SIGN_IN_OF: Record<string, string> = {
  "oauth-anthropic": "anthropic",
  "oauth-openai": "openai",
  "oauth-grok": "xai",
  "oauth-mistral": "mistral",
  "oauth-kimi": "moonshot",
  "oauth-openrouter": "openrouter",
  "oauth-vercel": "gateway",
};

/** The big labs first, then routers and clouds, then your own server. Anything new goes last. */
const ORDER = [
  "anthropic", "openai", "google", "xai", "mistral", "moonshot", "deepseek",
  "openrouter", "gateway", "oauth-huggingface", "oauth-eurouter", "groq", "oauth-pollinations", "noveo",
  "aperture", "litellm", "custom",
];

/** Routers that front many labs' models: listed with the self-hosted servers, under "Your server/gateway". */
const GATEWAYS = new Set(["openrouter", "gateway"]);
/** A gateway, or a server of your own. */
export const isGateway = (b: Brand) => GATEWAYS.has(b.id) || b.ways.some((w) => w.way === "server");

/** What a first visit starts with. */
export const FEATURED = ["anthropic", "openai", "google"];

export const wayOf = (p: Pick<Preset, "group">): Way => (p.group === "selfhosted" ? "server" : p.group);
export const brandOf = (id: string): string => SIGN_IN_OF[id] ?? id;

/** The presets as labs, each with its ways in (a sign-in first), in ORDER. */
export function brandsOf(presets: Array<Pick<Preset, "id" | "label" | "group">>): Brand[] {
  const out = new Map<string, Brand>();
  for (const p of presets) {
    const id = brandOf(p.id);
    const b = out.get(id) ?? { id, label: p.label, ways: [] };
    // The lab's own source names it: OpenAI, not ChatGPT.
    if (id === p.id) b.label = p.label;
    b.ways.push({ way: wayOf(p), preset: p.id });
    out.set(id, b);
  }
  const rank = (id: string) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };
  const first = (w: Way) => (w === "signin" ? 0 : 1);
  for (const b of out.values()) b.ways.sort((a, z) => first(a.way) - first(z.way));
  return [...out.values()].sort((a, z) => rank(a.id) - rank(z.id));
}

/** How a tile says a lab is reached: "Sign in or API key". */
export function waysLabel(ways: Way[]): string {
  const names = { signin: "sign in", key: "API key", server: "your server" } as const;
  const text = [...new Set(ways)].map((w) => names[w]).join(" or ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
