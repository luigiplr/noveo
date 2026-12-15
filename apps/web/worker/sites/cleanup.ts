// Taking an account's sites down when the account is deleted. Its own module so worker/auth can
// call it without importing the /api/sites routes, which import worker/auth for the session.
import type { AccountsEnv } from "../auth";
import type { D1, SitesEnv } from "./bindings";
import { deleteScript } from "./platform";
import { scriptName, siteKey } from "./registry";

/** When an account is deleted: its sites come down (Better Auth's beforeDelete, worker/auth). Their files go with the next sweep (./sweep.ts). */
export async function deleteSitesOf(env: AccountsEnv & SitesEnv, userId: string) {
  if (!env.DB || !env.SITES_KV) return;
  const db = env.DB as unknown as D1;
  const { results } = await db.prepare(`select "name", "kind" from "site" where "userId" = ?`).bind(userId).all<{ name: string; kind: string | null }>();
  for (const r of results) {
    await env.SITES_KV.delete(siteKey(r.name));
    if (r.kind === "worker") await deleteScript(env, scriptName(r.name));
  }
}
