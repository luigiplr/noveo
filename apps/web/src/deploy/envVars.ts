// The variables a deploy sends, and each host's shape for them. Import-free, so it runs under
// `node --test` (scripts/deploy-env.test.mjs).
//
// What goes: the project's .env.local (src/envFile.ts: Supabase's URL and anon key, Neon's
// DATABASE_URL, any key the user gave the agent), plus Deploy's own database URL field. When
// both set DATABASE_URL, .env.local wins: it is the one the app ran with here.
//
// Where they go: the host's own environment, never a file in the upload. NEXT_PUBLIC_* are
// inlined into the client bundle by `next build`, so they must exist when the build runs: on
// Vercel and Railway the build reads the host's variables; for Cloudflare the build runs in the
// guest, so those (and only those) go into its environment (buildEnv).

export type DeployEnv = {
  /** Name to value. Values are secrets: never logged, never in a file that is uploaded. */
  env: Record<string, string>;
  /** Where DATABASE_URL came from, if it is set. */
  databaseFrom: "secrets" | "field" | "backend" | "site" | null;
  /** Both were set and differ: Deploy's field was not used. */
  fieldOverridden: boolean;
};

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

/** The project's secrets with Deploy's database URL field merged in (the secret wins). */
export function mergeDeployEnv(secrets: Record<string, string> | undefined, databaseUrlField?: string): DeployEnv {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets ?? {})) if (NAME.test(k) && typeof v === "string" && v) env[k] = v;
  const own = env.DATABASE_URL;
  const field = databaseUrlField?.trim() || undefined;
  if (!own && field) env.DATABASE_URL = field;
  return {
    env,
    databaseFrom: own ? "secrets" : field ? "field" : null,
    fieldOverridden: !!own && !!field && own !== field,
  };
}

/**
 * A site's variables: the project's (secrets and Deploy's field), then its environment's backend
 * (each environment's own database, or production's), then the site's own, each over the last.
 */
export function layerEnv(base: DeployEnv, backend: Record<string, string> | null, site: Record<string, string> | null): DeployEnv {
  const env = { ...base.env };
  for (const layer of [backend, site]) for (const [k, v] of Object.entries(layer ?? {})) if (NAME.test(k) && typeof v === "string" && v) env[k] = v;
  const databaseFrom = site?.DATABASE_URL ? "site" : backend?.DATABASE_URL ? "backend" : base.databaseFrom;
  return { env, databaseFrom, fieldOverridden: base.fieldOverridden && databaseFrom === "field" };
}

const isPublic = (name: string) => name.startsWith("NEXT_PUBLIC_");

/** The names, sorted, for the UI and the log. */
export const envNames = (env: Record<string, string>) => Object.keys(env).sort();
/** Name and value pairs, in envNames' order. */
const envEntries = (env: Record<string, string>) => Object.entries(env).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** "Sends 2 environment variables: A, B", or null when there are none. */
export function envSummary(names: string[]): string | null {
  if (!names.length) return null;
  return `Sends ${names.length} environment variable${names.length === 1 ? "" : "s"}: ${names.join(", ")}`;
}

/**
 * Vercel: one project env per variable (POST /v10/projects/:id/env, upsert), read by its builds and
 * the live app. A production site sets production's; the others set preview's (Vercel's deploys
 * that aren't production build with those). Two non-production sites on one Vercel project share them.
 */
export function vercelEnvBodies(env: Record<string, string>, production = true) {
  const target = production ? ["production" as const] : ["preview" as const];
  return envEntries(env).map(([key, value]) => ({ key, value, type: "encrypted" as const, target }));
}

/**
 * Cloudflare Workers: bindings on the script upload. NEXT_PUBLIC_* are public by design, so they
 * are plain vars; the rest are secrets (write-only in the dashboard). With nodejs_compat and a
 * compatibility date after 2025-04-01 the Worker reads both from process.env.
 */
export function cloudflareBindings(env: Record<string, string>) {
  return envEntries(env).map(([name, text]) => (isPublic(name) ? { type: "plain_text" as const, name, text } : { type: "secret_text" as const, name, text }));
}

/** Railway: the service's variables (variableCollectionUpsert), which its build and the app both read. */
export function railwayVariables(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(envEntries(env));
}

/** A build that runs in the guest (Cloudflare): only what `next build` inlines into the bundle. */
export function buildEnv(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(envEntries(env).filter(([k]) => isPublic(k)));
}

/** The build env as a file the build script sources (`set -a; . file`), quoted for sh. */
export function shellEnv(env: Record<string, string>): string {
  return envEntries(env).map(([k, v]) => `${k}='${v.replace(/'/g, `'\\''`)}'`).join("\n") + (Object.keys(env).length ? "\n" : "");
}
