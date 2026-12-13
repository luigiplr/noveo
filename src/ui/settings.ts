// Where model calls go: an OpenAI-compatible base URL, an optional key, custom headers
// and a model id. Saved in this browser's localStorage. The Vercel AI Gateway preset
// runs on libfx's own gateway path; every other preset is a libfx custom provider.

export type PresetId = "gateway" | "openrouter" | "litellm" | "aperture" | "custom";
export type Header = { key: string; value: string };
export type ModelSettings = {
  preset: PresetId;
  baseUrl: string;
  apiKey: string;
  headers: Header[];
  model: string;
  /** How requests travel: the browser's fetch, or the no-CORS tunnel (src/net.ts). Unset: the tunnel when the relay is up and the URL is another origin. */
  network?: "direct" | "tunnel";
};

/** Whether the relay behind the tunnel answers (set once at start). */
let relayUp = false;
export const setRelayUp = (up: boolean) => { relayUp = up; };
export const relayIsUp = () => relayUp;

export function isCrossOrigin(s: ModelSettings) {
  try { return new URL(s.baseUrl).origin !== location.origin; } catch { return false; }
}

/** Whether this source's requests go through the tunnel. */
export function viaTunnel(s: ModelSettings) {
  if (!isCrossOrigin(s)) return false;
  return s.network ? s.network === "tunnel" && relayUp : relayUp;
}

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
};

export const PRESETS: Preset[] = [
  {
    id: "gateway",
    label: "Vercel AI Gateway",
    baseUrl: () => "https://ai-gateway.vercel.sh/v1",
    model: "anthropic/claude-sonnet-5.5",
    keyHint: "AI Gateway API key",
    note: "Any model AI Gateway lists. Runs the Chat agent and the fx terminal.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: () => "https://openrouter.ai/api/v1",
    model: "anthropic/claude-sonnet-4.5",
    keyHint: "OpenRouter API key",
    note: "OpenRouter answers browser requests (CORS), so it works from this tab.",
  },
  {
    id: "litellm",
    label: "LiteLLM",
    baseUrl: () => "http://localhost:4000/v1",
    model: "claude-sonnet",
    keyHint: "LiteLLM key (optional)",
    note: "A LiteLLM proxy on this machine. It allows any origin by default.",
  },
  {
    id: "aperture",
    label: "Tailscale Aperture",
    baseUrl: () => `${location.origin}/aperture/v1`,
    model: "anthropic/claude-sonnet-5.5",
    keyHint: null,
    note: "Through the dev server's /aperture proxy: your tailnet identity, no key.",
    available: () => __APERTURE__,
  },
  {
    id: "custom",
    label: "Custom",
    baseUrl: () => "https://",
    model: "",
    keyHint: "API key (optional)",
    note: "Any server that speaks OpenAI Chat Completions.",
  },
];

export const presetOf = (id: PresetId) => PRESETS.find((p) => p.id === id) ?? PRESETS[PRESETS.length - 1];

export function fromPreset(id: PresetId, keep?: Partial<ModelSettings>): ModelSettings {
  const p = presetOf(id);
  return { preset: id, baseUrl: p.baseUrl(), apiKey: keep?.apiKey ?? "", headers: keep?.headers ?? [], model: p.model };
}

const KEY = "factory.modelSettings.v1";

function defaults(): ModelSettings {
  // The old UI kept an AI Gateway key and a model in their own keys.
  let legacyKey = "", legacyModel = "";
  try {
    legacyKey = localStorage.getItem("aiGatewayKey") ?? "";
    legacyModel = localStorage.getItem(__APERTURE__ ? "apertureModel" : "model") ?? "";
  } catch {}
  const s = fromPreset(__APERTURE__ && !legacyKey ? "aperture" : "gateway", { apiKey: legacyKey });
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
        if (s.preset === "aperture") s.baseUrl = presetOf("aperture").baseUrl();
        return s;
      }
    }
  } catch {}
  return defaults();
}

export function saveSettings(s: ModelSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

export const headerRecord = (s: ModelSettings): Record<string, string> =>
  Object.fromEntries(s.headers.filter((h) => h.key.trim()).map((h) => [h.key.trim(), h.value]));

export const providerLabel = (s: ModelSettings) => presetOf(s.preset).label;

/** A short name for the model id, for the top bar. */
export function modelLabel(id: string) {
  const m = id.split("/").pop() ?? id;
  const claude = m.match(/^claude-(opus|sonnet|haiku|fable)-(\d+)[.-](\d+)/i);
  if (claude) return `${claude[1][0].toUpperCase()}${claude[1].slice(1)} ${claude[2]}.${claude[3]}`;
  return m || "no model";
}

export type Problem = { level: "error" | "warn" | "info"; text: string; fix?: string; field?: "baseUrl" | "apiKey" | "model" };

/** What would stop this configuration working from a browser tab, before any request. */
export function problems(s: ModelSettings): Problem[] {
  const out: Problem[] = [];
  let url: URL | null = null;
  try {
    url = new URL(s.baseUrl);
  } catch {
    out.push({ level: "error", field: "baseUrl", text: s.baseUrl.trim() && s.baseUrl !== "https://" ? "Enter a full URL, like https://host/v1." : "Enter the server's base URL." });
  }
  if (url) {
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      out.push({ level: "error", field: "baseUrl", text: "Use https, or http only for localhost." });
    if (url.search || url.hash || url.username)
      out.push({ level: "error", field: "baseUrl", text: "Leave out the query, fragment and user name." });
    if (url.origin !== location.origin && !viaTunnel(s) && s.preset !== "gateway") {
      out.push({
        level: "info",
        text: `Connecting directly, so ${url.host} must allow requests from ${location.origin} (CORS).`,
        fix: relayUp ? "Choose Through the tunnel to skip CORS." : "The tunnel's relay isn't answering on this server, so only a direct connection is possible.",
      });
    }
  }
  if (s.preset === "gateway") {
    if (!s.apiKey.trim()) out.push({ level: "error", field: "apiKey", text: "AI Gateway needs a key." });
    if (s.headers.some((h) => h.key.trim()) && !viaTunnel(s))
      out.push({ level: "warn", text: "AI Gateway's CORS rules reject most extra headers; the page drops any it doesn't allow." });
  }
  if (s.preset === "aperture" && !__APERTURE__)
    out.push({ level: "error", text: "The dev server was started without APERTURE_URL, so /aperture goes nowhere.", fix: "Restart it with APERTURE_URL=https://<aperture host> pnpm dev." });
  if (!s.model.trim()) out.push({ level: "error", field: "model", text: "Enter a model id, or load the list." });
  return out;
}

/** Model ids from `{baseUrl}/models`, with the key and headers. */
export async function fetchModels(s: ModelSettings): Promise<string[]> {
  const net: typeof fetch = viaTunnel(s) ? (await import("@/net")).tunnelFetch : (i, n) => fetch(i, n);
  const headers: Record<string, string> = { ...headerRecord(s) };
  if (s.apiKey.trim()) headers.authorization = `Bearer ${s.apiKey.trim()}`;
  let r: Response;
  try {
    r = await net(`${s.baseUrl.replace(/\/+$/, "")}/models`, { headers: s.preset === "gateway" && !viaTunnel(s) ? {} : headers });
  } catch (e) {
    const cross = (() => { try { return new URL(s.baseUrl).origin !== location.origin; } catch { return false; } })();
    throw new Error(
      cross
        ? `The browser could not reach ${s.baseUrl}/models. Either it is not running, or it doesn't allow requests from ${location.origin} (CORS).`
        : `The request failed: ${(e as Error).message}`,
    );
  }
  if (!r.ok) throw new Error(`${s.baseUrl}/models answered ${r.status}${r.status === 401 || r.status === 403 ? ": check the key" : ""}.`);
  const body = await r.json();
  return [...new Set<string>((body.data ?? body.models ?? []).map((m: { id: string }) => m.id).filter(Boolean))].sort();
}
