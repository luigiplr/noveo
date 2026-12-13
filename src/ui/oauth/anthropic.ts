// Claude through Anthropic's API: an API key the user makes in the Claude Console. Anthropic
// offers third-party apps no OAuth for this; signing in with a Claude Pro/Max plan is only
// for Anthropic's own apps (Claude Code, Claude.ai), so v0id doesn't offer it (see README).
// This checks a pasted key at once, against Anthropic's own model list.
import { netFetch } from "@/net";

/** Where to make a key (console.anthropic.com/settings/keys redirects here). */
export const ANTHROPIC_KEY_URL = "https://platform.claude.com/settings/keys";

export type KeyCheck = { ok: true; models: string[] } | { ok: false; reason: string };

/** Whether `key` is an Anthropic API key that works, with the models it can use. */
export async function checkAnthropicKey(key: string, signal?: AbortSignal): Promise<KeyCheck> {
  const k = key.trim();
  if (!k) return { ok: false, reason: "Paste a key." };
  // sk-ant-oat…: a Claude plan's sign-in token, which only Anthropic's own apps may use.
  if (k.startsWith("sk-ant-oat")) return { ok: false, reason: "That's a Claude plan token. Use an API key." };
  if (!k.startsWith("sk-ant-")) return { ok: false, reason: "Anthropic keys start with sk-ant-." };
  let r: Response;
  try {
    r = await netFetch("https://api.anthropic.com/v1/models?limit=1000", {
      // Anthropic answers browser requests only with this header (its CORS opt-in).
      headers: { "x-api-key": k, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      signal,
    });
  } catch {
    return { ok: false, reason: "Couldn't reach Anthropic." };
  }
  if (r.status === 401) return { ok: false, reason: "Key rejected." };
  if (r.status === 403) return { ok: false, reason: "Key lacks access." };
  if (!r.ok) return { ok: false, reason: `Anthropic answered ${r.status}.` };
  const body = await r.json().catch(() => ({}));
  const models = ((body.data ?? []) as Array<{ id?: string }>).map((m) => m.id).filter((x): x is string => !!x);
  return { ok: true, models };
}
