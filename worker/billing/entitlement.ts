// What a Noveo account has paid for. Hosting and credits come with Pro (a Stripe subscription,
// kept in D1's `subscription` table by Better Auth's Stripe plugin). Free features never ask.
import type { D1 } from "../sites/bindings";

export type EntitlementEnv = { DB?: unknown; HOSTING_FOR_ALL?: string; PRO_LIVE?: string };

export async function hasPro(env: EntitlementEnv, userId: string): Promise<boolean> {
  if (env.HOSTING_FOR_ALL === "1") return true;
  // Pro isn't sold yet (wrangler.jsonc PRO_LIVE): nobody has it, whatever a sandbox checkout left.
  if (env.PRO_LIVE !== "1") return false;
  const db = env.DB as D1 | undefined;
  if (!db) return false;
  try {
    const row = await db.prepare(`select 1 as ok from "subscription" where "referenceId" = ? and "status" in ('active', 'trialing') limit 1`).bind(userId).first();
    return !!row;
  } catch {
    // No subscription table yet: nobody has Pro.
    return false;
  }
}
