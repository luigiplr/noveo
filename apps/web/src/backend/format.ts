// The Backend card's pure parts (src/backend/connect.ts, BackendSettings.tsx): what a connection
// records, the variables it sets, its dashboard, the line the agent gets, and the files a Supabase
// app starts with. No browser or guest calls here, so scripts/backend.test.mjs can run it in Node.

import type { SiteEnv } from "../deploy/types";

export type BackendProvider = "supabase" | "neon";

/**
 * A database of its own for a non-production environment (Project settings › Backend): a Neon
 * branch of the linked project, or a second Supabase project. Production is the link itself.
 */
export type EnvDb =
  | { provider: "neon"; branchId: string; name: string; databaseUrl: string; parent?: string; at: number }
  | { provider: "supabase"; ref: string; name: string; anonKey: string; dbPassword?: string; at: number };

/** One project's backend, kept in this browser's IndexedDB (src/backend/store.ts). */
export type BackendLink = {
  provider: BackendProvider;
  /** Supabase's project ref, or Neon's project id. */
  id: string;
  name: string;
  /** Supabase: the generated database password (only when Noveo created the project). */
  dbPassword?: string;
  /** Neon: the pooled connection string, the password in it. */
  databaseUrl?: string;
  /** Supabase: the browser key of the linked (production) project, kept since sites have environments. */
  anonKey?: string;
  /** Databases of their own for Preview and Development sites. */
  envs?: Partial<Record<Exclude<SiteEnv, "production">, EnvDb>>;
  /** Which database this tab's dev server (.env.local) uses: the linked one, or Development's. */
  tab?: "production" | "development";
};

export const PROVIDER_LABEL: Record<BackendProvider, string> = { supabase: "Supabase", neon: "Neon" };

/** The variables a connection puts in .env.local, by name and value. */
export function envFor(link: BackendLink, anonKey?: string): Record<string, string> {
  if (link.provider === "supabase") return { NEXT_PUBLIC_SUPABASE_URL: supabaseUrl(link.id), NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey ?? "" };
  return { DATABASE_URL: link.databaseUrl ?? "" };
}
/** An environment's own database's variables. */
export function envDbVars(db: EnvDb): Record<string, string> {
  return db.provider === "supabase" ? { NEXT_PUBLIC_SUPABASE_URL: supabaseUrl(db.ref), NEXT_PUBLIC_SUPABASE_ANON_KEY: db.anonKey } : { DATABASE_URL: db.databaseUrl };
}

/**
 * The backend variables a site in `env` gets: its environment's own database when it has one,
 * else the linked project's. `own` says which: a site without its own database shares production's.
 * Empty values are left out (an older Supabase link has no anon key kept: the project's secrets keep theirs).
 */
export function backendVarsFor(link: BackendLink, env: SiteEnv): { vars: Record<string, string>; own: boolean } {
  const db = env === "production" ? undefined : link.envs?.[env];
  const vars = db ? envDbVars(db) : envFor(link, link.anonKey);
  return { vars: Object.fromEntries(Object.entries(vars).filter(([, v]) => v)), own: !!db || env === "production" };
}

/**
 * The link as run_sql and the tab use it: aimed at Development's database while the tab uses it,
 * so the agent's changes land there first and reach production through a publish.
 */
export function tabLink(link: BackendLink): BackendLink {
  const dev = link.tab === "development" ? link.envs?.development : undefined;
  if (!dev) return link;
  return dev.provider === "neon" ? { ...link, databaseUrl: dev.databaseUrl } : { ...link, id: dev.ref, anonKey: dev.anonKey };
}

/** A Neon branch's or Supabase project's name for an environment: "acme-preview". */
export const envDbName = (base: string, env: SiteEnv) => `${base}-${env === "development" ? "dev" : env}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 60);

export const ENV_NAMES: Record<BackendProvider, string[]> = {
  supabase: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"],
  neon: ["DATABASE_URL"],
};

const supabaseUrl = (ref: string) => `https://${ref}.supabase.co`;

export function dashboardUrl(link: Pick<BackendLink, "provider" | "id">): string {
  return link.provider === "supabase"
    ? `https://supabase.com/dashboard/project/${encodeURIComponent(link.id)}`
    : `https://console.neon.tech/app/projects/${encodeURIComponent(link.id)}`;
}

/** Where each provider makes the token the card asks for. */
export const TOKEN_URL: Record<BackendProvider, string> = {
  supabase: "https://supabase.com/dashboard/account/tokens",
  neon: "https://console.neon.tech/app/settings/api-keys",
};

/** The agent's one line about the connected backend (src/agent.ts). */
export function backendLine(link: BackendLink | null): string {
  if (!link) return "";
  const name = JSON.stringify(link.name);
  if (link.provider === "supabase")
    return `Backend: the Supabase project ${name} is connected. NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are in .env.local (gitignored); lib/supabase/client.js and lib/supabase/server.js make clients. You may create tables: one run_sql call with a name per change (saved in supabase/migrations), row level security on. When the app needs sign-in, use Supabase Auth through @supabase/ssr.`;
  return `Backend: the Neon project ${name} is connected. DATABASE_URL is in .env.local (gitignored), so lib/db.js uses it. You may create tables: one run_sql call with a name per change (saved in db/migrations).`;
}

/** A database password: 24 letters and digits from the browser's CSPRNG. */
export function generatePassword(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const out: string[] = [];
  // Rejection sampling keeps every character equally likely.
  while (out.length < 24) for (const b of random(32)) if (b < 256 - (256 % chars.length) && out.length < 24) out.push(chars[b % chars.length]!);
  return out.join("");
}

type ApiKey = { name?: string; type?: string | null; api_key?: string | null };
/** The key a browser may hold: the legacy anon key, else the newer publishable one. */
export function pickAnonKey(keys: ApiKey[]): string | undefined {
  return (keys.find((k) => k.name === "anon" && k.api_key)?.api_key ?? keys.find((k) => k.type === "publishable" && k.api_key)?.api_key) ?? undefined;
}

/** db/migrations/20261213190000_add_todos.sql, the migrate tool's naming. */
export function migrationPath(dir: string, name: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/\D/g, "").slice(0, 14);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "change";
  return `${dir}/${stamp}_${slug}.sql`;
}

/** Rows as a short JSON block for the agent, cut at a size it can read. */
export function rowsText(rows: unknown): string {
  if (!Array.isArray(rows)) return rows == null ? "Done." : JSON.stringify(rows).slice(0, 8000);
  if (!rows.length) return "Done. No rows.";
  const shown = rows.slice(0, 200);
  const text = JSON.stringify(shown, null, 1);
  const more = rows.length > shown.length ? `\n(${rows.length - shown.length} more rows)` : "";
  return (text.length > 12000 ? text.slice(0, 12000) + "\n…" : text) + more;
}

/** The Supabase starter files (@supabase/ssr's Next.js setup), written only where missing. */
export const SUPABASE_FILES: Record<string, string> = {
  "lib/supabase/client.js": `// Supabase in client components.
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
`,
  "lib/supabase/server.js": `// Supabase in server components, server actions and route handlers.
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(list) {
        // A server component can't set cookies; the proxy or a server action refreshes them.
        try { for (const { name, value, options } of list) cookieStore.set(name, value, options); } catch {}
      },
    },
  });
}
`,
};

/** Exact versions, each at least two weeks old when pinned (2026-12). */
export const SUPABASE_PACKAGES = ["@supabase/supabase-js@2.119.2", "@supabase/ssr@0.12.7"];
