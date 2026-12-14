// How each CLI harness reaches its models, and starting it on a pty in the project folder.
// A CLI runs on a provider's key saved in this browser, or through a connected gateway that
// has its models (src/harness/gateways.ts): Claude Code needs Claude models, Codex GPT models,
// OpenCode and pi take whatever there is. Keys go in the process environment only, never onto
// the Linux disk: Claude Code reads its key through a key helper, Codex through a provider whose
// env_key names it, OpenCode and pi from the environment. The guest's memory then holds a key,
// so Linux takes no more snapshots until it restarts, as with the project's own secrets.
import { APP_DIR, holdSnapshots, spawnProgram } from "@/linux";
import { configFor, isConfigured, presetOf, type PresetId } from "@/ui/settings";
import { oauthOf } from "@/ui/oauth";
import { CLIS, type CliId } from "./catalog";
import { anthropicBase, gatewayKey, gatewayWith, type Gateway } from "./gateways";
import { cliBin, ensureTools } from "./install";
import { harnessState, modelFor } from "./state";

const keyOf = (p: PresetId) => (isConfigured(p) ? configFor(p).apiKey.trim() : "");

/** The provider keys a CLI would get, by variable. */
function keysFor(id: CliId): Record<string, string> {
  return Object.fromEntries(Object.entries(CLIS[id].keys).map(([p, v]) => [v, keyOf(p as PresetId)]).filter(([, k]) => k));
}

export type Route = { via: "key"; label: string } | { via: "signin"; label: string } | { via: "gateway"; label: string; gateway: Gateway };

// Claude Code can run on a Claude Pro/Max sign-in: Noveo's (src/ui/oauth/anthropicOAuth.ts) is
// made with Claude Code's own OAuth client, and Claude Code takes the token in
// CLAUDE_CODE_OAUTH_TOKEN, so it stays off the disk too.
const claudeSignIn = () => oauthOf("oauth-anthropic");
const signedInToClaude = () => !!claudeSignIn()?.status().signedIn;

/** How the CLI would reach its models now, or null when nothing it can use is connected. */
export function routeFor(id: CliId): Route | null {
  const c = CLIS[id];
  const keys = Object.entries(c.keys).filter(([p]) => keyOf(p as PresetId)).map(([p]) => presetOf(p as PresetId).label);
  if (keys.length) return { via: "key", label: keys.length > 1 ? `your ${keys.slice(0, -1).join(", ")} and ${keys.at(-1)} keys` : `your ${keys[0]} key` };
  if (id === "claude" && signedInToClaude()) return { via: "signin", label: "your Claude sign-in" };
  const g = c.provider ? gatewayWith(c.provider) : harnessState().gateways[0] ?? null;
  return g ? { via: "gateway", label: g.name, gateway: g } : null;
}

/** Who to connect, for a CLI with nothing to run on yet. */
export function connectName(id: CliId) {
  const p = CLIS[id].provider;
  return p === "anthropic" ? "Anthropic" : p === "openai" ? "OpenAI" : "a provider";
}

/** The gateway's id for one of Claude Code's models: its own name, or Vercel's "anthropic/…" one. */
function gatewayClaude(g: Gateway, model: string) {
  const dotted = `anthropic/${model.replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;
  return [model, dotted].find((m) => g.anthropic.includes(m)) ?? null;
}
/** A gateway's models for Codex: its newest GPT models, then its newest Claude ones. */
function gatewayGpt(g: Gateway) {
  const newest = (ids: string[]) => [...ids].filter((m) => !m.endsWith("-fast")).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const gpt = newest(g.openai.filter((m) => !/claude/i.test(m))).slice(0, 5);
  const claude = newest(g.openai.filter((m) => /claude/i.test(m))).slice(0, 3);
  return [...gpt, ...claude];
}

/** The models to offer for a CLI, by how it would run. */
export function modelsFor(id: CliId): { id: string; label: string; note: string }[] {
  const c = CLIS[id];
  const r = routeFor(id);
  if (r?.via !== "gateway") return c.models;
  if (id === "claude") return c.models.filter((m) => gatewayClaude(r.gateway, m.id));
  if (id === "codex") return gatewayGpt(r.gateway).map((m) => ({ id: m, label: m, note: r.gateway.name }));
  return c.models;
}

/** The model the CLI starts with: the one picked, if this route offers it, else the first. */
export function startModel(id: CliId) {
  const offered = modelsFor(id);
  const picked = modelFor(harnessState(), id);
  return offered.some((m) => m.id === picked) ? picked : offered[0]?.id ?? "";
}

/** Arguments and environment for a CLI on a route. */
async function launchFor(id: CliId, r: Route, model: string): Promise<{ args: string[]; env: Record<string, string> }> {
  const c = CLIS[id];
  if (r.via === "key") return { args: c.args(model), env: keysFor(id) };
  if (r.via === "signin") {
    const token = await claudeSignIn()!.token();
    return { args: ["--model", model], env: { CLAUDE_CODE_OAUTH_TOKEN: token } };
  }
  const g = r.gateway;
  const key = gatewayKey(g);
  switch (id) {
    case "claude":
      return { args: c.args(gatewayClaude(g, model) ?? model), env: { NOVEO_ANTHROPIC_KEY: key, ANTHROPIC_BASE_URL: anthropicBase(g) } };
    case "codex":
      return {
        args: [
          "-c", `model_providers.noveo={name=${JSON.stringify(g.name)},base_url=${JSON.stringify(g.base)},env_key="OPENAI_API_KEY",wire_api="responses"}`,
          "-c", "model_provider=noveo",
          ...(model ? ["--model", model] : []),
        ],
        env: { OPENAI_API_KEY: key },
      };
    case "opencode": {
      // OpenCode's Anthropic and OpenAI providers, pointed at the gateway; nothing written to disk.
      const options = { baseURL: g.base, apiKey: key };
      const claude = g.anthropic.find((m) => !m.includes("/"));
      return {
        args: c.args(model),
        env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { anthropic: { options }, openai: { options } }, ...(claude ? { model: `anthropic/${claude}` } : {}) }) },
      };
    }
    case "pi":
      return { args: c.args(model), env: { ANTHROPIC_BASE_URL: anthropicBase(g), ANTHROPIC_API_KEY: key, OPENAI_BASE_URL: g.base, OPENAI_API_KEY: key } };
  }
}

export async function startCli(id: CliId, size: { cols: number; rows: number }) {
  const c = CLIS[id];
  const r = routeFor(id);
  if (!r) throw new Error(`Connect ${connectName(id)} or a gateway in Settings to use ${c.name}.`);
  const { args, env } = await launchFor(id, r, startModel(id));
  await ensureTools(id);
  holdSnapshots();
  const bin = cliBin(c);
  const options = { ...size, cwd: APP_DIR, env: { ...c.env, ...env } };
  return c.runtime ? spawnProgram(c.runtime, [bin, ...args], options) : spawnProgram(bin, args, options);
}
