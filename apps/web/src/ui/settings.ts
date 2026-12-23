import { codexModels, signedIn as chatgptSignedIn } from "./chatgpt";
import { PRO_LIVE } from "@/account/session";
import { repairBaseUrl } from "./baseUrl";
import { OAUTH_PROVIDERS, oauthOf, type OAuthId } from "./oauth";
import { modelFetch, type SavedModelNetwork } from "./modelNetwork";
import { getCatalogue } from "./catalogue";
import { newerVersion } from "./modelCatalogue";
export { setRelayUp } from "./modelNetwork";

// Where model calls go: an OpenAI-compatible base URL, an optional key, custom headers
// and a model id. Saved in this browser's localStorage. The Vercel AI Gateway preset
// runs on libfx's own gateway path; every other preset is a libfx custom provider.

export type PresetId =
  | "chatgpt"
  | "openai" | "anthropic" | "moonshot" | "deepseek" | "google" | "xai" | "groq" | "mistral" | "openrouter" | "gateway"
  | "litellm" | "aperture" | "custom"
  /** Noveo credits (Pro): our Worker's /api/ai/v1 with the account's session (worker/credits). */
  | "noveo"
  /** Signed in with OAuth (src/ui/oauth). */
  | OAuthId
  /** A model provider an installed plugin declares (src/plugins/providers.ts). */
  | `plugin:${string}`;
type Header = { key: string; value: string };
export type ModelSettings = {
  preset: PresetId;
  baseUrl: string;
  apiKey: string;
  headers: Header[];
  model: string;
  /** No source chosen yet (a fresh visitor with no dev Aperture): nothing is active until one is set. */
  unset?: boolean;
  /** Automatic/direct-first, or always through the extension or paired Relay app. */
  network?: SavedModelNetwork;
  /** The chat agent's reasoning effort, where the model has levels; unset is the model's own default. No UI sets it: the e2e suite pins Haiku at "low". */
  effort?: "low" | "medium" | "high";
};

export type Preset = {
  id: PresetId;
  label: string;
  baseUrl: () => string;
  model: string;
  /** What the key field asks for, or null when the preset needs none. */
  keyHint: string | null;
  note: string;
  /** Only offered when it can work here. */
  available?: () => boolean;
  /** How it is reached: a plan you sign in to, a key you paste, or a server of your own. */
  group: "signin" | "key" | "selfhosted";
  /** Two letters for its tile (a neutral monogram, not the company's logo). */
  mark: string;
  /** Where to make a key. */
  keyUrl?: string;
};

// Each provider's own OpenAI-compatible base URL (checked 2026-12-13: {base}/models answers
// 401 without a key, Gemini 404) and a current model; "Load models" lists the rest.
const key = (id: PresetId, label: string, mark: string, baseUrl: string, model: string, keyUrl: string, note: string): Preset => ({
  id, label, mark, baseUrl: () => baseUrl, model, keyHint: `${label} API key`, keyUrl, note, group: "key",
});

export const PRESETS: Preset[] = [
  {
    id: "chatgpt",
    label: "ChatGPT",
    mark: "Gp",
    group: "signin",
    baseUrl: () => "https://chatgpt.com/backend-api/codex",
    model: "gpt-6.1-sol",
    keyHint: null,
    note: "Uses your ChatGPT plan.",
    // chatgpt.com's Codex API refuses browser requests (no CORS, checked 2026-12-12 by
    // scripts/oauth-check.mjs), and without the relay there is no other way to reach it.
    available: () => false,
  },
  {
    id: "noveo",
    label: "Noveo credits",
    mark: "No",
    group: "signin",
    // Same origin: the session cookie goes with each call, so no key is stored or sent.
    baseUrl: () => `${location.origin}/api/ai/v1`,
    model: "claude-sonnet-5-5",
    keyHint: null,
    note: "Pro credits. No key, nothing stored.",
    available: () => PRO_LIVE,
  },
  key("openai", "OpenAI", "Oa", "https://api.openai.com/v1", "gpt-6.3-astra", "https://platform.openai.com/api-keys",  ""),
  key("anthropic", "Anthropic", "An", "https://api.anthropic.com/v1/", "claude-sonnet-5-5", "https://platform.claude.com/settings/keys", ""),
  key("moonshot", "Moonshot Kimi", "Ki", "https://api.moonshot.ai/v1", "kimi-k3.1-pro", "https://platform.moonshot.ai/console/api-keys", ""),
  key("deepseek", "DeepSeek", "Ds", "https://api.deepseek.com/v1", "deepseek-chat", "https://platform.deepseek.com/api_keys", ""),
  key("google", "Google Gemini", "Ge", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-4-neon", "https://aistudio.google.com/apikey", ""),
  key("xai", "xAI", "xA", "https://api.x.ai/v1", "grok-4.7", "https://console.x.ai", ""),
  key("groq", "Groq", "Gq", "https://api.groq.com/openai/v1", "openai/gpt-oss-120b", "https://console.groq.com/keys", ""),
  key("mistral", "Mistral", "Mi", "https://api.mistral.ai/v1", "mistral-large-latest", "https://console.mistral.ai/api-keys", ""),
  key("openrouter", "OpenRouter", "Or", "https://openrouter.ai/api/v1", "anthropic/claude-sonnet-5.5", "https://openrouter.ai/settings/keys", "One key, many models."),
  {
    ...key("gateway", "Vercel AI Gateway", "Ag", "https://ai-gateway.vercel.sh/v1", "anthropic/claude-sonnet-5.5", "https://vercel.com/docs/ai-gateway", ""),
    keyHint: "AI Gateway API key",
  },
  {
    id: "litellm",
    label: "LiteLLM",
    mark: "Ll",
    group: "selfhosted",
    baseUrl: () => "http://localhost:4000/v1",
    model: "claude-sonnet",
    keyHint: "Key (optional)",
    note: "LiteLLM on this machine.",
  },
  {
    id: "aperture",
    label: "Tailscale Aperture",
    mark: "Ap",
    group: "selfhosted",
    // Under `pnpm dev` with APERTURE_URL, the dev server's proxy; elsewhere the visitor's
    // own Aperture, called from the tab (src/ui/aperture.ts).
    baseUrl: () => (__APERTURE__ ? `${location.origin}/aperture/v1` : "https://"),
    model: "anthropic/claude-sonnet-5.5",
    keyHint: null,
    note: "Your tailnet login. No key.",
  },
  {
    id: "custom",
    label: "Custom",
    mark: "··",
    group: "selfhosted",
    baseUrl: () => "https://",
    model: "",
    keyHint: "API key (optional)",
    note: "Any OpenAI-compatible server.",
  },
  // Sign-ins other than ChatGPT (src/ui/oauth): hidden when this build has no client id for them.
  ...OAUTH_PROVIDERS.map((p): Preset => ({
    id: p.id,
    label: p.label,
    mark: p.label.slice(0, 2),
    group: "signin",
    baseUrl: () => p.baseUrl,
    model: p.defaultModel,
    keyHint: null,
    note: p.note,
    available: () => p.available(),
  })),
];

export const presetOf = (id: PresetId) => PRESETS.find((p) => p.id === id) ?? PRESETS.at(-1)!;

/**
 * Adds a preset after Custom, where plugins' providers go (src/plugins/providers.ts), so every
 * list of sources shows it and the fallback above stays the last built-in. Returns its remover.
 */
export function addPreset(p: Preset): () => void {
  if (PRESETS.some((x) => x.id === p.id)) throw new Error(`There's already a model source called ${p.id}.`);
  PRESETS.splice(PRESETS.findIndex((x) => x.id === "custom") + 1, 0, p);
  return () => { const i = PRESETS.indexOf(p); if (i >= 0) PRESETS.splice(i, 1); };
}

/**
 * Whose models each source has, by models.dev's ids. Not Aperture: what it can run depends on the
 * providers its tailnet pays for. Not ChatGPT or Noveo credits: their plans say which models.
 */
const CATALOGUED: Partial<Record<PresetId, string>> = {
  openai: "openai", anthropic: "anthropic", "oauth-anthropic": "anthropic", google: "google", xai: "xai",
  moonshot: "moonshotai", deepseek: "deepseek", mistral: "mistral", groq: "groq",
  openrouter: "openrouter", "oauth-openrouter": "openrouter", gateway: "vercel", "oauth-vercel": "vercel",
};
/** The model a source starts on: its preset's, or a newer version of the same one once that's out. */
function defaultModel(p: Preset) {
  const provider = CATALOGUED[p.id];
  return provider ? newerVersion(p.model, getCatalogue(), provider) : p.model;
}

export function fromPreset(id: PresetId, keep?: Partial<ModelSettings>): ModelSettings {
  const p = presetOf(id);
  return { preset: id, baseUrl: p.baseUrl(), apiKey: keep?.apiKey ?? "", headers: keep?.headers ?? [], model: defaultModel(p) };
}

const KEY = "factory.modelSettings.v1";

function defaults(): ModelSettings {
  // The old UI kept an AI Gateway key and a model in their own keys.
  let legacyKey = "", legacyModel = "";
  try {
    legacyKey = localStorage.getItem("aiGatewayKey") ?? "";
    legacyModel = localStorage.getItem(__APERTURE__ ? "apertureModel" : "model") ?? "";
  } catch {}
  // AI Gateway only for someone who already had a key in the old UI; Aperture in dev; otherwise nothing yet.
  if (!legacyKey && !__APERTURE__) return { ...fromPreset("openai"), unset: true };
  const s = fromPreset(legacyKey ? "gateway" : "aperture", { apiKey: legacyKey });
  if (legacyModel) s.model = legacyModel;
  return s;
}

export function loadSettings(): ModelSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as ModelSettings;
      if (s && typeof s.baseUrl === "string" && Array.isArray(s.headers)) {
        // A saved Aperture preset follows the page's origin (the port can change).
        if (s.preset === "aperture") s.baseUrl = apertureBase(s.baseUrl);
        s.baseUrl = repairBaseUrl(s.baseUrl);
        // A source that can't run here (ChatGPT from a browser) gives way to the default. A plugin's
        // provider registers after this runs; its saved address and key are all a turn needs.
        if (s.preset.startsWith("plugin:")) return s;
        if (presetOf(s.preset).id === s.preset && (presetOf(s.preset).available?.() ?? true)) return s;
      }
    }
  } catch {}
  return defaults();
}

/** The dev proxy follows the page's origin (the port can change); a direct Aperture URL stays as saved. */
function apertureBase(saved: string) {
  let proxied = true;
  try { const u = new URL(saved); proxied = u.hostname === location.hostname && u.pathname.replace(/\/+$/, "") === "/aperture/v1"; } catch {}
  return proxied ? presetOf("aperture").baseUrl() : saved;
}

export function saveSettings(s: ModelSettings) {
  // Saved as it works: a pasted address repaired (src/ui/baseUrl.ts), whatever the source.
  s = { ...s, baseUrl: repairBaseUrl(s.baseUrl) };
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  saveProviderConfig(s);
}

// Each provider keeps its own key, model, URL and headers, so switching back finds them.
const CONFIGS = "factory.providerConfigs.v1";
type Configs = Partial<Record<PresetId, ModelSettings>>;
function configs(): Configs {
  try { return JSON.parse(localStorage.getItem(CONFIGS) ?? "{}") as Configs; } catch { return {}; }
}
export function saveProviderConfig(s: ModelSettings) {
  s = { ...s, baseUrl: repairBaseUrl(s.baseUrl) };
  try { localStorage.setItem(CONFIGS, JSON.stringify({ ...configs(), [s.preset]: s })); } catch {}
}
/** Drops a provider's saved key, URL and headers (Remove on the AI providers page). */
export function forgetProviderConfig(id: PresetId) {
  const { [id]: _gone, ...rest } = configs();
  try { localStorage.setItem(CONFIGS, JSON.stringify(rest)); } catch {}
}
/** The provider's saved settings, or its preset's defaults. */
export function configFor(id: PresetId): ModelSettings {
  const saved = configs()[id];
  // Repaired on the way out too: one saved while another provider was in use was kept as typed.
  if (saved && saved.preset === id) return { ...saved, baseUrl: repairBaseUrl(id === "aperture" ? apertureBase(saved.baseUrl) : saved.baseUrl) };
  return fromPreset(id);
}
/** Whether a provider has what it needs saved (a key, or nothing to need). */
export function isConfigured(id: PresetId): boolean {
  const p = presetOf(id);
  if (id === "chatgpt") return chatgptSignedIn();
  const signIn = oauthOf(id);
  if (signIn) return signIn.status().signedIn;
  const saved = configs()[id];
  if (p.group === "key") return !!saved?.apiKey.trim();
  return !!saved;
}

/** Anthropic answers a browser only when it is asked to (its API refuses CORS otherwise). */
export const ANTHROPIC_BROWSER = { "anthropic-dangerous-direct-browser-access": "true" };

export const headerRecord = (s: ModelSettings): Record<string, string> =>
  Object.fromEntries(s.headers.filter((h) => h.key.trim()).map((h) => [h.key.trim(), h.value]));

export const providerLabel = (s: ModelSettings) => s.unset ? "No model yet" : presetOf(s.preset).label;

export { latestModels, modelLabel } from "./modelNames";

export type Problem = { level: "error" | "warn" | "info"; text: string; fix?: string; field?: "baseUrl" | "apiKey" | "model" | "account" };

/** What would stop this configuration working from a browser tab, before any request. */
export function problems(s: ModelSettings): Problem[] {
  const out: Problem[] = [];
  if (s.unset) return [{ level: "error", text: "Choose a model source." }];
  if (s.preset === "chatgpt" || oauthOf(s.preset)) {
    const signedIn = s.preset === "chatgpt" ? chatgptSignedIn() : !!oauthOf(s.preset)?.status().signedIn;
    if (!signedIn) out.push({ level: "error", field: "account", text: "Sign in first." });
    if (!s.model.trim()) out.push({ level: "error", field: "model", text: "Enter a model." });
    return out;
  }
  let url: URL | null = null;
  try {
    // Judged as it will be used: a scheme or /v1 left off is repaired, not an error.
    url = new URL(repairBaseUrl(s.baseUrl));
  } catch {
    out.push({ level: "error", field: "baseUrl", text: s.baseUrl.trim() && s.baseUrl !== "https://" ? "Enter a full URL." : "Enter a URL." });
  }
  if (url) {
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      out.push({ level: "error", field: "baseUrl", text: "Use https, or http on localhost." });
    if (url.search || url.hash || url.username)
      out.push({ level: "error", field: "baseUrl", text: "Remove the query and fragment." });
  }
  if (presetOf(s.preset).group === "key" && s.preset !== "gateway" && !s.apiKey.trim())
    out.push({ level: "error", field: "apiKey", text: `${presetOf(s.preset).label} needs an API key.` });
  if (s.preset === "gateway") {
    if (!s.apiKey.trim()) out.push({ level: "error", field: "apiKey", text: "AI Gateway needs an API key." });
  }
  if (!s.model.trim()) out.push({ level: "error", field: "model", text: "Enter a model." });
  return out;
}

/** Model ids from `{baseUrl}/models`, with the key and headers. */
export async function fetchModels(s: ModelSettings): Promise<string[]> {
  if (s.preset === "chatgpt") return codexModels();
  const net = await modelFetch(s);
  const signIn = oauthOf(s.preset);
  if (signIn) return signIn.models(net);
  const headers: Record<string, string> = { ...headerRecord(s) };
  if (s.apiKey.trim()) headers.authorization = `Bearer ${s.apiKey.trim()}`;
  // Anthropic's model list is its native API: the key in x-api-key, with a version.
  if (s.preset === "anthropic" && s.apiKey.trim()) Object.assign(headers, { "x-api-key": s.apiKey.trim(), "anthropic-version": "2023-06-01", ...ANTHROPIC_BROWSER });
  let r: Response;
  try {
    r = await net(`${s.baseUrl.replace(/\/+$/, "")}/models`, { headers });
  } catch (e) {
    const cross = (() => { try { return new URL(s.baseUrl).origin !== location.origin; } catch { return false; } })();
    throw new Error(
      cross
        ? `Couldn't reach ${new URL(s.baseUrl).host}.`
        : `The request failed: ${(e as Error).message}`, { cause: e },
    );
  }
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "Key rejected." : `Couldn't load models (${r.status}).`);
  const body = await r.json();
  return [...new Set<string>((body.data ?? body.models ?? []).map((m: { id: string }) => m.id).filter(Boolean))].sort();
}
