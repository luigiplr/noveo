// Gateways the CLI harnesses can run through instead of a provider's own key: Tailscale Aperture
// (your tailnet login, no key) and Vercel AI Gateway (its key). Each answers Anthropic's Messages
// API and OpenAI's Responses API at its base URL, so Claude Code and Codex work with no Anthropic
// or OpenAI account when the gateway has their models. Which it has is read from its model list:
// Claude models for Claude Code, GPT models (on /v1/responses) for Codex.
import { modelFetch } from "@/ui/modelNetwork";
import { configFor, headerRecord, isConfigured, loadSettings, presetOf } from "@/ui/settings";
import { harnessState, setHarnessState } from "./state";

export type Gateway = {
  preset: "aperture" | "gateway";
  name: string;
  /** The OpenAI-style base, ending in /v1; Anthropic's is the same without it. */
  base: string;
  /** Empty for Aperture, which knows you by your tailnet login. */
  key: string;
  /** Claude models on /v1/messages, for Claude Code. */
  anthropic: string[];
  /** Models on /v1/responses, for Codex: GPT ones, then Claude ones (Codex runs on those too). */
  openai: string[];
};

const GATEWAYS = ["aperture", "gateway"] as const;
// `requires_client_auth`: Aperture routes it on the caller's own subscription token, which the
// gateway route doesn't have, so those models are left out.
type Listed = { id: string; supported_endpoints?: string[]; metadata?: { provider?: { requires_client_auth?: boolean } } };

/** The Anthropic base for a gateway: its base without the trailing /v1. */
export const anthropicBase = (g: Gateway) => g.base.replace(/\/v1\/?$/, "");
/** What the CLI sends as its key: the gateway's, or a placeholder Aperture ignores. */
export const gatewayKey = (g: Gateway) => g.key || "aperture";

type GatewayPreset = (typeof GATEWAYS)[number];

/** A gateway's saved route, without waiting for its model list. */
export function configuredGateway(preset: GatewayPreset): Gateway | null {
  return gatewayConfig(preset)?.gateway ?? null;
}

function gatewayConfig(preset: GatewayPreset) {
  // The source in use counts even if it was never saved as a provider (dev's default Aperture).
  const active = loadSettings();
  const inUse = !active.unset && active.preset === preset;
  if (!inUse && !isConfigured(preset)) return null;
  const s = inUse ? active : configFor(preset);
  let base = s.baseUrl.replace(/\/+$/, "");
  // Linux keeps localhost to itself, so a gateway on this page's own origin is out of its reach,
  // except the dev server's Aperture proxy: the CLIs get Aperture's real host, and the page
  // answers Linux's requests for it through that proxy (devApertureUrl in src/guestNet.ts).
  const proxied = preset === "aperture" && !!__APERTURE_HOST__ && /^https?:\/\/[^/]+\/aperture\/v1$/.test(base);
  const launchBase = proxied ? `https://${__APERTURE_HOST__}/v1` : base;
  // Whichever dev origin it was saved from, the list is read through this page's own proxy.
  if (proxied) base = `${location.origin}/aperture/v1`;
  try { if (!proxied && (new URL(base).origin === location.origin || !base.startsWith("https:"))) return null; } catch { return null; }
  const key = s.apiKey.trim();
  if (preset === "gateway" && !key) return null;
  return {
    s,
    listBase: base,
    gateway: { preset, name: presetOf(preset).label, base: launchBase, key, anthropic: [], openai: [] } satisfies Gateway,
  };
}

async function detect(preset: GatewayPreset): Promise<Gateway | null> {
  const config = gatewayConfig(preset);
  if (!config) return null;
  const { s, listBase, gateway } = config;
  const net = await modelFetch(s);
  const r = await net(`${listBase}/models`, { headers: { ...headerRecord(s), ...(s.apiKey.trim() ? { authorization: `Bearer ${s.apiKey.trim()}` } : {}) } });
  if (!r.ok) return null;
  const body = (await r.json()) as { data?: Listed[] };
  const models = (body.data ?? []).filter((m) => m.metadata?.provider?.requires_client_auth !== true);
  const serves = (m: Listed, path: string) => !m.supported_endpoints || m.supported_endpoints.includes(path);
  return {
    ...gateway,
    anthropic: models.filter((m) => /claude/i.test(m.id) && serves(m, "/v1/messages")).map((m) => m.id),
    openai: [
      ...models.filter((m) => /(^|\/)(gpt|o\d)/i.test(m.id) && serves(m, "/v1/responses")),
      ...models.filter((m) => /claude/i.test(m.id) && m.supported_endpoints?.includes("/v1/responses")),
    ].map((m) => m.id),
  };
}

let running: Promise<void> | null = null;
/** Reads each connected gateway's model list (again, when Settings may have changed). */
export function detectGateways() {
  return (running ??= Promise.all(GATEWAYS.map((p) => detect(p).catch(() => null)))
    .then((found) => setHarnessState({ gateways: found.filter((g): g is Gateway => !!g && (g.anthropic.length > 0 || g.openai.length > 0)) }))
    .finally(() => { running = null; }));
}

/** The first gateway with models of this kind. */
export const gatewayWith = (kind: "anthropic" | "openai") => harnessState().gateways.find((g) => g[kind].length > 0) ?? null;
