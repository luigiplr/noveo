// How each CLI harness reaches its models, and starting it on a pty in the project folder.
// A CLI runs on a provider's key saved in this browser, or through a connected gateway that
// has its models (src/harness/gateways.ts): Claude Code needs Claude models, Codex GPT models,
// OpenCode and pi take whatever there is. Keys go in the process environment only, never onto
// the Linux disk: Claude Code reads its key through a key helper, Codex through a provider whose
// env_key names it, OpenCode and pi from the environment. Each key goes in as a placeholder the
// page swaps back as the request leaves (src/guestSecrets.ts), so Linux's memory holds none and
// its snapshots go on. Where that can't work (Noveo Relay's direct sockets), the real key goes in
// and Linux takes no more snapshots until it restarts.
import { APP_DIR, holdSnapshots, spawnProgram } from "@/linux";
import { sealLaunch } from "@/guestSecrets";
import { GUEST_BUN } from "@/guestBun";
import { configFor, isConfigured, presetOf, type PresetId } from "@/ui/settings";
import { oauthOf } from "@/ui/oauth";
import { getCatalogue } from "@/ui/catalogue";
import { newerVersion, newestFirst } from "@/ui/modelCatalogue";
import { modelLabel } from "@/ui/modelNames";
import { CLIS, connectName, type CliId } from "./catalog";
import { anthropicBase, configuredGateway, gatewayKey, gatewayWith, type Gateway } from "./gateways";
import { cliBin, ensureTools, prepareCli } from "./install";
import { harnessState, modelFor } from "./state";
import { opencodeSignIns, piSignIns, signInsFor } from "./signIns";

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
  // pi and OpenCode also run on the person's sign-ins (./signIns.ts), beside their keys.
  const signIns = id === "pi" || id === "opencode" ? signInsFor(id).map((p) => `${p.label} sign-in`) : [];
  if (signIns.length) { const all = [...keys.map((k) => `${k} key`), ...signIns]; return { via: "key", label: `your ${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0]}` }; }
  if (keys.length) return { via: "key", label: keys.length > 1 ? `your ${keys.slice(0, -1).join(", ")} and ${keys.at(-1)} keys` : `your ${keys[0]} key` };
  if (id === "claude" && signedInToClaude()) return { via: "signin", label: "your Claude sign-in" };
  // Claude Code and Codex need a detected compatible model. pi and OpenCode can start on the
  // saved gateway itself; a model-list probe must not make an active connection look absent.
  const g = c.provider
    ? gatewayWith(c.provider)
    : harnessState().gateways[0] ?? configuredGateway("aperture") ?? configuredGateway("gateway");
  return g ? { via: "gateway", label: g.name, gateway: g } : null;
}

/** The gateway's id for one of Claude Code's models: its own name, or Vercel's "anthropic/…" one. */
function gatewayClaude(g: Gateway, model: string) {
  const dotted = `anthropic/${model.replace(/-(\d+)-(\d+)$/, "-$1.$2")}`;
  return [model, dotted].find((m) => g.anthropic.includes(m)) ?? null;
}
/** A gateway's models for Codex: its newest GPT models, then its newest Claude ones. */
function gatewayGpt(g: Gateway) {
  const newest = (ids: string[]) => newestFirst(ids.filter((m) => !m.endsWith("-fast")), getCatalogue());
  const gpt = newest(g.openai.filter((m) => !/claude/i.test(m))).slice(0, 5);
  const claude = newest(g.openai.filter((m) => /claude/i.test(m))).slice(0, 3);
  return [...gpt, ...claude];
}

/**
 * Claude Code's models: the newest version of each in the catalogue (or the one written there,
 * where a gateway doesn't have the newer yet), and an older one the person picked.
 */
function claudeModels(has: (id: string) => boolean) {
  const { models } = CLIS.claude;
  const offered = models.flatMap((m) => {
    const id = [newerVersion(m.id, getCatalogue(), "anthropic"), m.id].find(has);
    return id ? [{ ...m, id, label: modelLabel(id) }] : [];
  });
  const picked = harnessState().model.claude;
  if (picked && has(picked) && !offered.some((m) => m.id === picked)) offered.push({ id: picked, label: modelLabel(picked), note: "Older" });
  return offered;
}

/** The models to offer for a CLI, by how it would run. */
export function modelsFor(id: CliId): { id: string; label: string; note: string }[] {
  const c = CLIS[id];
  const r = routeFor(id);
  if (id === "claude") return claudeModels((m) => r?.via !== "gateway" || !!gatewayClaude(r.gateway, m));
  if (r?.via !== "gateway") return c.models;
  if (id === "codex") return gatewayGpt(r.gateway).map((m) => ({ id: m, label: m, note: r.gateway.name }));
  return c.models;
}

/** The model the CLI starts with: the one picked, if this route offers it, else the first. */
export function startModel(id: CliId) {
  const offered = modelsFor(id);
  const picked = modelFor(harnessState(), id);
  return offered.some((m) => m.id === picked) ? picked : offered[0]?.id ?? "";
}

// First-run defaults, so a CLI opens straight into a session: no trust, onboarding, update or
// permission questions. Linux in the tab is the sandbox, as it is for fx, so the CLIs run their
// tools without asking. None of it is secret; the keys stay in the environment.
const claudeSettings = (withKey: boolean) => JSON.stringify({
  permissions: { defaultMode: "bypassPermissions" },
  skipDangerousModePermissionPrompt: true,
  // Pick the classic renderer: don't probe fullscreen and fall back after its startup watchdog.
  tui: "default",
  prefersReducedMotion: true,
  ...(withKey ? { apiKeyHelper: 'printf %s "$NOVEO_ANTHROPIC_KEY"' } : {}),
});
const CODEX_DEFAULTS = [
  "-c", 'approval_policy="never"',
  "-c", 'sandbox_mode="danger-full-access"',
  "-c", `projects."${APP_DIR}".trust_level="trusted"`,
  "-c", "check_for_update_on_startup=false",
  "-c", "notice.hide_full_access_warning=true",
  // Its host binary isn't installed (catalog.ts): off, so Codex doesn't warn about it.
  "-c", "features.code_mode=false",
];
const codexProvider = (name: string, base: string) => [
  "-c", `model_providers.noveo={name=${JSON.stringify(name)},base_url=${JSON.stringify(base)},env_key="OPENAI_API_KEY",wire_api="responses"}`,
  "-c", "model_provider=noveo",
];
const OPENCODE_DEFAULTS = { autoupdate: false, share: "disabled", permission: { edit: "allow", bash: "allow", webfetch: "allow" } };

/** Arguments and environment for a CLI on a route, shared by terminal and headless sessions. */
export async function launchFor(id: CliId, r: Route, model: string): Promise<{ args: string[]; env: Record<string, string>; providers?: Record<string, unknown> }> {
  const c = CLIS[id];
  const g = r.via === "gateway" ? r.gateway : null;
  const key = g ? gatewayKey(g) : "";
  switch (id) {
    case "claude": {
      if (r.via === "signin") return { args: ["--settings", claudeSettings(false), ...c.args(model)], env: { CLAUDE_CODE_OAUTH_TOKEN: await claudeSignIn()!.token() } };
      const args = ["--settings", claudeSettings(true), ...c.args(g ? gatewayClaude(g, model) ?? model : model)];
      return { args, env: g ? { NOVEO_ANTHROPIC_KEY: key, ANTHROPIC_BASE_URL: anthropicBase(g) } : keysFor(id) };
    }
    case "codex":
      return {
        args: [...(g ? codexProvider(g.name, g.base) : codexProvider("OpenAI", "https://api.openai.com/v1")), ...CODEX_DEFAULTS, ...c.args(model)],
        env: g ? { OPENAI_API_KEY: key } : keysFor(id),
      };
    case "opencode": {
      // OpenCode's Anthropic and OpenAI providers, pointed at the gateway when that's the route.
      const options = g ? { baseURL: g.base, apiKey: key } : null;
      const claude = g?.anthropic.find((m) => /sonnet/.test(m)) ?? g?.anthropic[0];
      // Or its keys and the person's sign-ins, each sign-in a provider of its own; one starts it when there's no key.
      const s = g ? null : await opencodeSignIns();
      const keys = g ? {} : keysFor(id);
      const start = claude ? `anthropic/${claude}` : !model && !Object.keys(keys).length ? s?.model : null;
      const config = { ...OPENCODE_DEFAULTS, ...(options || s ? { provider: { ...(options ? { anthropic: { options }, openai: { options } } : {}), ...s?.provider } } : {}), ...(start ? { model: start } : {}) };
      return { args: c.args(model), env: { ...keys, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } };
    }
    case "pi": {
      await import("./piModels").then((m) => m.routePi(g));
      if (g) return { args: c.args(model), env: { ANTHROPIC_BASE_URL: anthropicBase(g), ANTHROPIC_API_KEY: key, OPENAI_BASE_URL: g.base, OPENAI_API_KEY: key }, providers: { anthropic: { baseUrl: anthropicBase(g) }, openai: { baseUrl: g.base } } };
      // Its keys and the person's sign-ins; a sign-in's model starts it when nothing else would give it one.
      const keys = keysFor(id), s = await piSignIns();
      const own = Object.keys(keys).length || s.env.ANTHROPIC_OAUTH_TOKEN || s.env.NOVEO_SIGNIN_OPENAI;
      return { args: c.args(model || (own ? "" : s.model ?? "")), env: { ...keys, ...s.env }, providers: s.providers };
    }
  }
}

/** The launch with its keys sealed (placeholders), or as it was with snapshots stopped when they can't be. */
export async function sealOrHold<T extends { args: string[]; env: Record<string, string> }>(launch: T): Promise<T> {
  const sealed = await sealLaunch(launch);
  if (sealed) return sealed;
  holdSnapshots();
  return launch;
}

export async function startCli(id: CliId, size: { cols: number; rows: number }) {
  const c = CLIS[id];
  const r = routeFor(id);
  if (!r) throw new Error(`Connect ${connectName(id)} or a gateway in Settings to use ${c.name}.`);
  // Its own session continued, or a fresh one told what other harnesses did (./handoff.ts), with
  // Noveo's tools, the person's connections and plugins as MCP servers (./mcpServers.ts).
  // First-run answers and MCP config run beside each other. Search tools install in the
  // background: a slow registry must never hold the pty hostage.
  const prepared = prepareCli(id);
  const launched = await import("./handoff").then((m) => m.withConversation(id, launchFor(id, r, startModel(id)).then(async (l) => (await import("./mcpServers")).withMcpServers(id, l))));
  void ensureTools(id).catch(() => {});
  await prepared;
  const { args, env } = await sealOrHold(launched);
  const bin = cliBin(c);
  // The tab's xterm draws 24-bit colour; without COLORTERM a CLI rounds its theme to 256 colours.
  const options = { ...size, cwd: APP_DIR, env: { COLORTERM: "truecolor", ...c.env, ...env } };
  // A CLI that is a JavaScript file (pi) runs on the disk's Bun: there is no Node.
  return bin.endsWith(".js") ? spawnProgram(GUEST_BUN, [bin, ...args], options) : spawnProgram(bin, args, options);
}
