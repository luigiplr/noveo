// Real sign-ins for e2e/live.spec.ts, run in the page (the dev server serves this file, and the
// spec imports it there): each provider's account as the app keeps it, checked with one real,
// read-only call; a token saved the way the app's own paste form saves it; and forgetting it.
// Nothing here deploys, creates or changes anything at a provider.
import { deployNet } from "@/deploy";
import { credentials } from "@/deploy/store";
import { loadCredential, storeCredential } from "@/backend/credential";

export type Live = "github" | "vercel" | "cloudflare" | "railway" | "supabase" | "neon" | "exa" | "tavily";

/**
 * Whether this browser can reach an API that refuses browser tabs (Cloudflare's, Neon's): the
 * extension, or a Relay, paired now if one runs here (as the Network dialog pairs it).
 */
export const reach = async (): Promise<boolean> => (await import("@/deploy/reach")).canReachBlocked(true);

/** The signed-in account's name, from a real call with the stored token; null when not signed in. */
export async function account(p: Live): Promise<string | null> {
  switch (p) {
    case "github": {
      const t = await (await import("@/github")).githubToken();
      if (!t) return null;
      const r = await fetch("https://api.github.com/user", { headers: { authorization: `Bearer ${t}` } });
      if (!r.ok) throw new Error(`api.github.com/user answered ${r.status}`);
      return ((await r.json()) as { login: string }).login;
    }
    case "vercel":
    case "cloudflare":
    case "railway": {
      const saved = await credentials.get(p);
      if (!saved) return null;
      const c = p === "vercel"
        ? await (await import("@/deploy/vercelSignIn")).freshVercelCredential(saved as never)
        : await (await import("@/deploy/signIn")).freshCredential(p, saved);
      const net = deployNet();
      if (p === "vercel") return (await (await import("@/deploy/vercel")).vercelConnect(net, c.token)).user;
      if (p === "railway") return (await (await import("@/deploy/railway")).railwayConnect(net, c.token)).user;
      const accounts = await (await import("@/deploy/cloudflare")).cloudflareConnect(net, c.token, (c as { accountId?: string }).accountId);
      return accounts.map((a) => a.name).join(", ") || "(an account by id)";
    }
    case "supabase":
    case "neon": {
      if (!(await loadCredential(p))) return null;
      const { freshToken } = await import("@/backend/credential");
      const t = await freshToken(p);
      if (p === "supabase") return (await (await import("@/backend/supabase")).supabaseOrgs(t)).map((o) => o.name).join(", ") || "(no organizations)";
      return (await (await import("@/backend/neon")).neonOrgs(t)).map((o) => o.name).join(", ") || "(a personal account)";
    }
    case "exa":
    case "tavily":
      // The sign-in's token exchange with the vendor is the real call; its MCP servers have no "who am I".
      return (await (await import("@/mcp/searchSignIn")).searchToken(p)) ? "signed in" : null;
  }
}

/** Saves a token as the app's paste form does, after the same check it makes. `accountId`: Cloudflare's, for an account-owned token (cfat_…), as the form's account field takes it. */
export async function paste(p: Live, token: string, accountId?: string): Promise<void> {
  const net = deployNet();
  switch (p) {
    case "github":
      await (await import("@/github")).signInWithToken(token);
      return;
    case "vercel": {
      const { user, scopes } = await (await import("@/deploy/vercel")).vercelConnect(net, token);
      await credentials.set("vercel", { token, user, teamId: scopes[0]?.id ?? undefined, teamName: scopes[0]?.name, choices: scopes.map((s) => ({ id: s.id, name: s.name })) });
      return;
    }
    case "cloudflare": {
      const accounts = await (await import("@/deploy/cloudflare")).cloudflareConnect(net, token, accountId);
      const pick = accounts.find((a) => a.id === accountId) ?? (accountId ? { id: accountId, name: accountId.slice(0, 8) + "…" } : accounts[0]);
      if (!pick) throw new Error("The token works, but can't list accounts.");
      await credentials.set("cloudflare", { token, accountId: pick.id, accountName: pick.name, choices: accounts });
      return;
    }
    case "railway": {
      const { user, workspaces } = await (await import("@/deploy/railway")).railwayConnect(net, token);
      await credentials.set("railway", { token, user, workspaceId: workspaces[0]?.id, workspaceName: workspaces[0]?.name, choices: workspaces });
      return;
    }
    case "supabase":
    case "neon":
      await storeCredential(p, token);
      return;
    case "exa":
    case "tavily":
      throw new Error(`${p} has no pasted token here: sign in instead.`);
  }
}

/** Forgets the sign-in in this browser. A Vercel sign-in's token is revoked too; a pasted one is left alone. */
export async function forget(p: Live): Promise<void> {
  switch (p) {
    case "github":
      return (await import("@/github")).disconnect();
    case "vercel": {
      const c = await credentials.get("vercel");
      if (c?.refreshToken) await (await import("@/deploy/vercelSignIn")).revokeVercel(c);
      return credentials.forget("vercel");
    }
    case "cloudflare":
    case "railway":
      return credentials.forget(p);
    case "supabase":
    case "neon":
      return storeCredential(p, null);
    case "exa":
    case "tavily":
      return (await import("@/mcp/searchSignIn")).searchSignOut(p);
  }
}
