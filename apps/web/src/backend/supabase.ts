// Supabase's Management API (https://api.supabase.com/api/v1) with a sign-in's token (./oauth.ts)
// or a pasted personal access token; both are bearer tokens here. api.supabase.com
// doesn't allow noveo.dev's origin, so netFetch carries it through the Network extension or a
// paired Relay; without either, the blocked-site dialog opens on its own (src/relay.ts).
import { withDefaults } from "@/headers";
import { netFetch } from "@/net";
import { pickAnonKey } from "./format";

const API = "https://api.supabase.com/v1";

export type SupabaseOrg = { slug: string; name: string };
export type SupabaseProject = { ref: string; name: string; status: string; organization_slug?: string };
/** Supabase's region groups: it picks the nearest data centre in each. */
export const SUPABASE_REGIONS = [
  { code: "americas", label: "Americas" },
  { code: "emea", label: "Europe" },
  { code: "apac", label: "Asia-Pacific" },
] as const;

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await netFetch(`${API}${path}`, {
    ...init,
    headers: withDefaults({ authorization: `Bearer ${token}`, ...(init.body && !(init.body instanceof FormData) ? { "content-type": "application/json" } : {}) }, init.headers),
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401) throw new Error("Supabase didn't accept the token. Sign in again or paste a new one.");
    let message = text;
    try { message = (JSON.parse(text) as { message?: string }).message ?? text; } catch {}
    throw new Error(message.slice(0, 300) || `Supabase answered ${res.status}.`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

export const supabaseOrgs = (token: string) => call<SupabaseOrg[]>(token, "/organizations");
export const supabaseProjects = (token: string) => call<SupabaseProject[]>(token, "/projects");

export function createSupabaseProject(token: string, p: { name: string; org: string; region: string; dbPass: string }) {
  return call<SupabaseProject>(token, "/projects", {
    method: "POST",
    body: JSON.stringify({ name: p.name, organization_slug: p.org, db_pass: p.dbPass, region_selection: { type: "smartGroup", code: p.region } }),
  });
}

/** Waits for a new project to come up (a minute or two), then returns its browser key. */
export async function supabaseAnonKey(token: string, ref: string, signal?: AbortSignal): Promise<string> {
  for (let i = 0; i < 60; i++) {
    signal?.throwIfAborted();
    const p = await call<SupabaseProject>(token, `/projects/${encodeURIComponent(ref)}`);
    if (p.status === "ACTIVE_HEALTHY") {
      const key = pickAnonKey(await call(token, `/projects/${encodeURIComponent(ref)}/api-keys`));
      if (key) return key;
    } else if (/FAILED|REMOVED|INACTIVE/.test(p.status)) {
      throw new Error(p.status === "INACTIVE" ? "That project is paused. Restore it in Supabase first." : "Supabase couldn't start that project.");
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("The project is taking a while. Try again in a minute.");
}

/** Runs SQL on the project's database as its owner (Management API, POST /database/query). */
export const supabaseQuery = (token: string, ref: string, query: string) =>
  call<unknown>(token, `/projects/${encodeURIComponent(ref)}/database/query`, { method: "POST", body: JSON.stringify({ query }) });

/** Supabase's security advisor (its Splinter lints). Marked experimental by Supabase. */
export const supabaseSecurityLints = (token: string, ref: string) =>
  call<{ lints?: unknown[] }>(token, `/projects/${encodeURIComponent(ref)}/advisors/security`).then((r) => r?.lints ?? []);

/** The project's Auth settings this needs: its main address and the addresses it may send people back to. */
export const supabaseAuthConfig = (token: string, ref: string) =>
  call<{ site_url?: string | null; uri_allow_list?: string | null }>(token, `/projects/${encodeURIComponent(ref)}/config/auth`);

export const setSupabaseAuthConfig = (token: string, ref: string, patch: { site_url?: string; uri_allow_list?: string }) =>
  call<unknown>(token, `/projects/${encodeURIComponent(ref)}/config/auth`, { method: "PATCH", body: JSON.stringify(patch) });

export type SupabaseBranch = { id: string; name: string; project_ref: string; status?: string };

/** A branch of the project (Supabase branching, on paid plans): its own database and keys. */
export const createSupabaseBranch = (token: string, ref: string, name: string) =>
  call<SupabaseBranch>(token, `/projects/${encodeURIComponent(ref)}/branches`, { method: "POST", body: JSON.stringify({ branch_name: name, persistent: true }) });

export const supabaseBranches = (token: string, ref: string) => call<SupabaseBranch[]>(token, `/projects/${encodeURIComponent(ref)}/branches`).then((b) => b ?? []);

/**
 * Deploys one Edge Function from its files (supabase/functions/<slug>/...): multipart, each file
 * under its path in the folder, and the entry point in the metadata. Supabase bundles it.
 */
export async function deploySupabaseFunction(token: string, ref: string, slug: string, files: { path: string; bytes: Uint8Array }[], entry = "index.ts") {
  const form = new FormData();
  form.append("metadata", JSON.stringify({ entrypoint_path: entry, name: slug, verify_jwt: true }));
  for (const f of files) form.append("file", new Blob([f.bytes as BlobPart]), f.path);
  return call<{ id?: string; slug?: string; version?: number }>(token, `/projects/${encodeURIComponent(ref)}/functions/deploy?slug=${encodeURIComponent(slug)}`, { method: "POST", body: form });
}
