// Provider keys in the app's files: secretlint's built-in rules (@secretlint/core, MIT, made to
// run in browsers too), which match each provider's own key format and skip documented example
// values. gitleaks' ruleset is Go regex with inline flags, which JavaScript can't run as is.
// Two Supabase cases are added here, since a key's format alone doesn't say which kind it is:
// a JWT whose payload says role "service_role" (the anon key is a JWT too, and is meant to be
// public), and the newer sb_secret_ keys (sb_publishable_ ones are public).
// Values never leave this module: a hit carries its kind and place, not the key.
import { lintSource } from "@secretlint/core";
import { builtinRules, recommendedRules } from "@secretlint/core/builtin";
import type { SourceText } from "./types";

export type SecretHit = { path: string; line: number; kind: string };

// secretlint's canary rules that match a fixed key prefix (low false-alarm risk) join the
// recommended set.
const EXTRA = new Set(["supabase", "sentry", "replicate", "digitalocean", "doppler", "postman"].map((n) => `@secretlint/secretlint-rule-${n}`));
const RULES = [
  ...recommendedRules.filter((r) => r.meta.id !== "@secretlint/secretlint-rule-filter-comments"),
  ...builtinRules.filter((r) => EXTRA.has(r.meta.id)),
  // Last: it drops what a `secretlint-disable` comment covers.
  ...recommendedRules.filter((r) => r.meta.id === "@secretlint/secretlint-rule-filter-comments"),
].map((rule) => ({ id: rule.meta.id, rule }));

/** Docs and samples: a value that only looks like a key. */
export const PLACEHOLDER = /x{6,}|X{6,}|\*{4,}|your[-_ ]?(?:api[-_ ]?)?(?:key|secret|token)|example|placeholder|dummy|changeme|replace[-_ ]?me|<[a-z_ -]+>|\.\.\./i;
/** A connection string to a database on this machine or in docker compose: local dev, not a secret. */
export const LOCAL_DB = /@(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|db|postgres|mysql|redis|mongo)(?::\d+)?(?:[/?]|$)/i;

const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;

const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{16,}/g;
const SB_SECRET = /\bsb_secret_[A-Za-z0-9_-]{20,}/g;

function jwtRole(payload: string): string | undefined {
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=")));
    return typeof json?.role === "string" ? json.role : undefined;
  } catch {
    return undefined;
  }
}

/** The Supabase cases secretlint leaves out. */
export function supabaseSecrets(f: SourceText): SecretHit[] {
  const out: SecretHit[] = [];
  for (const m of f.text.matchAll(JWT)) if (jwtRole(m[1]) === "service_role") out.push({ path: f.path, line: lineAt(f.text, m.index), kind: "Supabase service role key" });
  for (const m of f.text.matchAll(SB_SECRET)) if (!PLACEHOLDER.test(m[0])) out.push({ path: f.path, line: lineAt(f.text, m.index), kind: "Supabase secret key" });
  return out;
}

/** "found Stripe Live Secret Key: ****" → "Stripe Live Secret Key". */
export function kindOf(message: string): string {
  return message.replace(/^found\s+/i, "").replace(/\s*\([^)]*\)/g, "").replace(/:[\s\S]*$/, "").trim() || "Secret";
}

/** Every key-like value in one text, skipping placeholders. */
export async function secretsIn(f: SourceText): Promise<SecretHit[]> {
  const ext = f.path.match(/\.[^./]+$/)?.[0] ?? "";
  const r = await lintSource({
    source: { content: f.text, filePath: `/app/${f.path}`, ext, contentType: "text" },
    options: { config: { rules: RULES }, maskSecrets: true, noPhysicFilePath: true },
  });
  const hits: SecretHit[] = [];
  for (const m of r.messages) {
    const value = f.text.slice(m.range[0], m.range[1]);
    if (PLACEHOLDER.test(value) || LOCAL_DB.test(value)) continue;
    hits.push({ path: f.path, line: m.loc.start.line, kind: kindOf(m.message) });
  }
  hits.push(...supabaseSecrets(f));
  // One per line and kind (a connection string can match twice).
  const seen = new Set<string>();
  return hits.filter((h) => { const k = `${h.line}\0${h.kind}`; return !seen.has(k) && !!seen.add(k); });
}

/** Whether one value (an environment variable's) is a known kind of secret, and which. */
export async function secretKind(value: string): Promise<string | null> {
  return (await secretsIn({ path: "value.txt", text: value }))[0]?.kind ?? null;
}
