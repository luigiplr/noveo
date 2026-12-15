// The person's sign-ins (Settings → Sign in: Claude, ChatGPT, OpenRouter, Kimi, Hugging Face…)
// for the CLIs that take any provider: pi and OpenCode. Each sign-in is an OpenAI-compatible
// endpoint with a token (src/ui/oauth/types.ts), so it becomes a provider of the CLI's own,
// besides the keys it already gets. Two use the CLI's built-in provider instead: pi's Anthropic
// provider takes a Claude sign-in's token in ANTHROPIC_OAUTH_TOKEN, and its openai-codex
// provider a ChatGPT one (it reads the account from the token). OpenCode has neither by
// environment, so those two are pi's only.
//
// Tokens stay off the Linux disk, as keys do: the access token goes in the process environment,
// while the access and refresh tokens stay in this browser's IndexedDB (src/ui/oauth/core.ts).
// Asking the provider for a token refreshes and saves it there first, so fx, Claude Code and pi
// share one sign-in. pi's bundled pi-claude-pro extension makes that token's requests compatible
// with Claude Code. pi's providers are declared in its models.json, which holds only variable
// names ("$NOVEO_SIGNIN_…"); OpenCode's go in OPENCODE_CONFIG_CONTENT, itself an environment
// variable. A token is current when the CLI starts: one that expires while it runs needs a restart.
import { guestExec } from "@/linux";
import { configFor } from "@/ui/settings";
import { knownModels } from "@/ui/modelList";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/ui/oauth";

type Cli = "pi" | "opencode";
const NATIVE: Record<string, Cli[]> = { "oauth-anthropic": ["pi"], "oauth-openai": ["pi"] };
/** Sign-ins that are OpenAI-compatible endpoints of their own: the rest, for both CLIs. */
const usable = (p: OAuthProvider, cli: Cli) => (NATIVE[p.id] ? NATIVE[p.id]!.includes(cli) : true);

/** The sign-ins a CLI can run on now. */
export function signInsFor(cli: Cli): OAuthProvider[] {
  return OAUTH_PROVIDERS.filter((p) => p.available() && p.status().signedIn && usable(p, cli));
}

const short = (p: OAuthProvider) => p.id.replace(/^oauth-/, "");
const tokenVar = (p: OAuthProvider) => `NOVEO_SIGNIN_${short(p).toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
/** pi's and OpenCode's id for a sign-in's provider. */
const providerId = (p: OAuthProvider) => `noveo-${short(p)}`;

/** Its models: the list the model menu last loaded, else the one it starts with. */
function modelsOf(p: OAuthProvider): string[] {
  const cfg = configFor(p.id);
  const ids = knownModels(cfg);
  return ids?.length ? ids : [p.defaultModel].filter(Boolean);
}

/** Each sign-in's token and headers, read now. A sign-in that can't give one is left out. */
async function tokens(ps: OAuthProvider[]) {
  const got = await Promise.all(ps.map(async (p) => {
    try { return { p, token: await p.token(), headers: p.headers() }; } catch { return null; }
  }));
  return got.filter((x) => x !== null);
}

/**
 * pi: the environment for its sign-ins, after writing their providers into its models.json
 * (names of variables only; providers of its own already there are kept). `model` is a model to
 * start with when nothing else would give pi one.
 */
export async function piSignIns(): Promise<{ env: Record<string, string>; model: string | null; providers: Record<string, unknown> }> {
  const got = await tokens(signInsFor("pi"));
  const env: Record<string, string> = {};
  const providers: Record<string, unknown> = {};
  let model: string | null = null;
  for (const { p, token, headers } of got) {
    const v = tokenVar(p);
    env[v] = token;
    if (p.id === "oauth-anthropic") { env.ANTHROPIC_OAUTH_TOKEN = token; delete env[v]; continue; }
    if (p.id === "oauth-openai") { providers["openai-codex"] = { apiKey: `$${v}` }; continue; }
    const hdrs: Record<string, string> = {};
    Object.entries(headers).forEach(([name, value], i) => { env[`${v}_H${i}`] = value; hdrs[name] = `$${v}_H${i}`; });
    const ids = modelsOf(p);
    providers[providerId(p)] = {
      name: p.label, baseUrl: p.baseUrl, api: "openai-completions", apiKey: `$${v}`, authHeader: true,
      ...(Object.keys(hdrs).length ? { headers: hdrs } : {}),
      models: ids.map((id) => ({ id })),
    };
    model ??= ids[0] ? `${providerId(p)}/${ids[0]}` : null;
  }
  await writePiModels(providers);
  return { env, model, providers };
}

// Merges Noveo's providers into pi's models.json: its own "noveo-…" entries replaced, the person's
// kept, and openai-codex's apiKey set or cleared. Run with the providers as JSON on stdin.
const MERGE = `
const fs = require("fs"), path = require("path");
const dir = process.env.PI_CODING_AGENT_DIR || path.join(process.env.HOME, ".pi/agent");
const file = path.join(dir, "models.json");
let cur = {};
try { cur = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
const ours = JSON.parse(fs.readFileSync(0, "utf8"));
const providers = { ...(cur.providers || {}) };
for (const id of Object.keys(providers)) if (id.startsWith("noveo-")) delete providers[id];
const codex = providers["openai-codex"];
if (codex && typeof codex.apiKey === "string" && codex.apiKey.startsWith("$NOVEO_SIGNIN_")) {
  delete codex.apiKey;
  if (!Object.keys(codex).length) delete providers["openai-codex"];
}
for (const [id, p] of Object.entries(ours)) providers[id] = id === "openai-codex" ? { ...(providers[id] || {}), ...p } : p;
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(file, JSON.stringify({ ...cur, providers }, null, 2) + "\\n");
`;
async function writePiModels(providers: Record<string, unknown>) {
  await guestExec("node", ["-e", MERGE], { input: JSON.stringify(providers), timeoutMs: 30_000 }).catch(() => {});
}

/** OpenCode: its sign-ins as providers for OPENCODE_CONFIG_CONTENT (which is environment, so the token is inline). */
export async function opencodeSignIns(): Promise<{ provider: Record<string, unknown>; model: string | null }> {
  const got = await tokens(signInsFor("opencode"));
  const provider: Record<string, unknown> = {};
  let model: string | null = null;
  for (const { p, token, headers } of got) {
    const ids = modelsOf(p);
    provider[providerId(p)] = {
      npm: "@ai-sdk/openai-compatible", name: p.label,
      options: { baseURL: p.baseUrl, apiKey: token, ...(Object.keys(headers).length ? { headers } : {}) },
      models: Object.fromEntries(ids.map((id) => [id, {}])),
    };
    model ??= ids[0] ? `${providerId(p)}/${ids[0]}` : null;
  }
  return { provider, model };
}
