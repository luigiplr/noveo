// Neon's API (https://console.neon.tech/api/v2) with a sign-in's token (./oauth.ts) or a pasted
// API key. Its console API doesn't allow a browser origin, so netFetch carries it through the
// Network extension or a paired Relay. The SQL itself goes to Neon's HTTP endpoint, which does
// allow browsers, through @neondatabase/serverless.
import { withDefaults } from "@/headers";
import { netFetch } from "@/net";

const API = "https://console.neon.tech/api/v2";

export type NeonOrg = { id: string; name: string };
export type NeonProject = { id: string; name: string };

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await netFetch(`${API}${path}`, {
    ...init,
    headers: withDefaults({ authorization: `Bearer ${token}`, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) }, init.headers),
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401) throw new Error("Neon didn't accept the key. Sign in again or paste a new one.");
    let message = text;
    try { message = (JSON.parse(text) as { message?: string }).message ?? text; } catch {}
    throw new Error(message.slice(0, 300) || `Neon answered ${res.status}.`);
  }
  return JSON.parse(text) as T;
}

/** The account's organizations. An organization's own key can't list them: none, and it works in its own. */
export const neonOrgs = (token: string) =>
  call<{ organizations: NeonOrg[] }>(token, "/users/me/organizations").then((r) => r.organizations ?? [], (e: Error) => {
    if (/accept/.test(e.message) || e.name === "BlockedByBrowser") throw e;
    return [];
  });
export const neonProjects = (token: string, org?: string) =>
  call<{ projects: NeonProject[] }>(token, `/projects?limit=100${org ? `&org_id=${encodeURIComponent(org)}` : ""}`).then((r) => r.projects ?? []);

export const createNeonProject = (token: string, name: string, org?: string) =>
  call<{ project: NeonProject }>(token, "/projects", { method: "POST", body: JSON.stringify({ project: { name, ...(org ? { org_id: org } : {}) } }) }).then((r) => r.project);

/** The pooled connection string for the project's default branch and its first database. */
export async function neonDatabaseUrl(token: string, project: string): Promise<string> {
  const id = encodeURIComponent(project);
  // A new project's branch can take a moment to show; a few tries cover it.
  for (let i = 0; ; i++) {
    try {
      const { branches } = await call<{ branches: Array<{ id: string; default?: boolean }> }>(token, `/projects/${id}/branches`);
      const branch = branches.find((b) => b.default) ?? branches[0];
      if (!branch) throw new Error("That project has no branch yet.");
      const { databases } = await call<{ databases: Array<{ name: string; owner_name: string }> }>(token, `/projects/${id}/branches/${encodeURIComponent(branch.id)}/databases`);
      const db = databases[0];
      if (!db) throw new Error("That project has no database yet.");
      const q = new URLSearchParams({ branch_id: branch.id, database_name: db.name, role_name: db.owner_name, pooled: "true" });
      return (await call<{ uri: string }>(token, `/projects/${id}/connection_uri?${q}`)).uri;
    } catch (e) {
      if (i >= 4 || /accept/.test((e as Error).message) || (e as Error).name === "BlockedByBrowser") throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

/** One SQL statement over Neon's HTTP endpoint (it takes one per request). */
export async function neonQuery(databaseUrl: string, query: string): Promise<unknown> {
  const { neon } = await import("@neondatabase/serverless");
  return neon(databaseUrl).query(query);
}
