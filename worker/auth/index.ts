// /api/auth/*: Noveo accounts (./options.ts). One Better Auth instance per isolate and origin;
// the env is fixed for an isolate's life, so it is built once and reused.
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { AUTH_PATH, authOptions, type AuthEnv } from "./options";
import { deleteSitesOf } from "../sites/cleanup";
import type { SitesEnv } from "../sites/bindings";

export type AccountsEnv = AuthEnv & SitesEnv & {
  /** D1 (wrangler.jsonc d1_databases, infra/accounts.tf): users, sessions, accounts, passkeys. */
  DB?: NonNullable<BetterAuthOptions["database"]>;
  PRIMARY_HOST?: string;
};

type Auth = ReturnType<typeof betterAuth>;
const cache = new Map<string, Auth>();

/** Our own origins only: the site, and the dev server. */
function originOf(url: URL, env: AccountsEnv): string | null {
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost");
  if (local || url.hostname === env.PRIMARY_HOST || url.hostname.endsWith(".workers.dev")) return url.origin;
  return null;
}

export function authFor(request: Request, env: AccountsEnv): Auth | null {
  if (!env.DB || !env.BETTER_AUTH_SECRET) return null;
  const origin = originOf(new URL(request.url), env);
  if (!origin) return null;
  let auth = cache.get(origin);
  if (!auth) {
    auth = betterAuth(authOptions(env, origin, env.DB, { beforeDeleteUser: (id) => deleteSitesOf(env, id) }));
    cache.set(origin, auth);
  }
  return auth;
}

/** The signed-in user for a request, or null (for the hosting and credits routes). */
export async function sessionOf(request: Request, env: AccountsEnv) {
  const auth = authFor(request, env);
  if (!auth) return null;
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  // An anonymous account (./options.ts) is nobody yet: no hosting, no credits.
  return (session?.user as { isAnonymous?: boolean } | undefined)?.isAnonymous ? null : session;
}

export async function serveAuth(request: Request, env: AccountsEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== AUTH_PATH && !url.pathname.startsWith(`${AUTH_PATH}/`)) return null;
  const auth = authFor(request, env);
  if (!auth) {
    return new Response(JSON.stringify({ error: "Accounts aren't set up here." }), { status: 503, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  }
  return auth.handler(request);
}
