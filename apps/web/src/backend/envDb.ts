// A database of its own for a Preview or Development site (Project settings › Backend): a branch
// of the linked Neon project (a copy of production's data at that moment), or a Supabase branch
// (Supabase's branching, on paid plans) and, where branching isn't on, a second Supabase project
// in the same organization. Kept on the project's backend link (src/backend/format.ts EnvDb);
// deploys read it through src/deploy/env.ts, migrations through src/deploy/data.ts.
import { readEnv, setEnv } from "@/envFile";
import { freshToken } from "./credential";
import { envDbName, envDbVars, envFor, generatePassword, type BackendLink, type EnvDb } from "./format";
import { readLink, writeLink } from "./link";

type Env = "preview" | "development";

async function linked(projectId: string): Promise<{ link: BackendLink; token: string }> {
  const link = await readLink(projectId);
  if (!link) throw new Error("This project has no backend linked.");
  const token = await freshToken(link.provider);
  if (!token) throw new Error(`Sign in to ${link.provider === "neon" ? "Neon" : "Supabase"} first.`);
  return { link, token };
}

/** Makes the environment's database and keeps it on the link. `step` says what it's doing. */
export async function createEnvDb(projectId: string, env: Env, step: (text: string) => void): Promise<EnvDb> {
  const { link, token } = await linked(projectId);
  const name = envDbName(link.name, env);
  let db: EnvDb;
  if (link.provider === "neon") {
    const neon = await import("./neon");
    step("Branching the database");
    const branch = await neon.createNeonBranch(token, link.id, name);
    step("Getting its connection string");
    const databaseUrl = await neon.neonDatabaseUrl(token, link.id, branch.id);
    db = { provider: "neon", branchId: branch.id, name, databaseUrl, parent: branch.parent_id, at: Date.now() };
  } else {
    const sb = await import("./supabase");
    let ref: string | null = null, dbPassword: string | undefined;
    step("Branching the project");
    try {
      ref = (await sb.createSupabaseBranch(token, link.id, name)).project_ref;
    } catch (e) {
      // No branching on this plan: a second project in the same organization stands in.
      step(`No branching here (${(e as Error).message.slice(0, 80)}). Making a second project`);
      const org = (await sb.supabaseProjects(token)).find((p) => p.ref === link.id)?.organization_slug;
      if (!org) throw new Error("Couldn't find the project's organization to make a second project in.", { cause: e });
      dbPassword = generatePassword();
      ref = (await sb.createSupabaseProject(token, { name, org, region: "americas", dbPass: dbPassword })).ref;
    }
    step("Waiting for it to start");
    const anonKey = await sb.supabaseAnonKey(token, ref);
    db = { provider: "supabase", ref, name, anonKey, ...(dbPassword ? { dbPassword } : {}), at: Date.now() };
  }
  const now = (await readLink(projectId)) ?? link;
  await writeLink(projectId, { ...now, envs: { ...now.envs, [env]: db } });
  return db;
}

/** Neon: the branch's data made again from production's as it is now. */
export async function resetEnvDb(projectId: string, env: Env): Promise<void> {
  const { link, token } = await linked(projectId);
  const db = link.envs?.[env];
  if (db?.provider !== "neon" || !db.parent) throw new Error("Only a Neon branch can be reset from production.");
  await (await import("./neon")).resetNeonBranch(token, link.id, db.branchId, db.parent);
}

/** Forgets the environment's database (a Neon branch is deleted too; a Supabase one stays, to delete in Supabase). */
export async function removeEnvDb(projectId: string, env: Env): Promise<void> {
  const { link, token } = await linked(projectId);
  const db = link.envs?.[env];
  if (db?.provider === "neon") await (await import("./neon")).deleteNeonBranch(token, link.id, db.branchId).catch(() => {});
  const envs = { ...link.envs };
  delete envs[env];
  if (env === "development" && link.tab === "development") await pointTabAt(projectId, "production");
  await writeLink(projectId, { ...((await readLink(projectId)) ?? link), envs, ...(env === "development" ? { tab: "production" as const } : {}) });
}

/**
 * Which database the open project's dev server uses (its .env.local, src/envFile.ts):
 * Development's own, or the linked one. Only for the open project: secrets are written to its Linux.
 */
export async function pointTabAt(projectId: string, which: "production" | "development"): Promise<void> {
  const link = await readLink(projectId);
  if (!link) return;
  const dev = link.envs?.development;
  if (which === "development" && !dev) throw new Error("Development has no database of its own yet.");
  // An older Supabase link didn't keep its browser key: keep it now, before .env.local changes.
  let anonKey = link.anonKey;
  if (link.provider === "supabase" && !anonKey) anonKey = (await readEnv().catch(() => undefined))?.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const vars = which === "development" ? envDbVars(dev!) : envFor(link, anonKey);
  await setEnv(Object.fromEntries(Object.entries(vars).filter(([, v]) => v)));
  await writeLink(projectId, { ...link, tab: which, ...(anonKey ? { anonKey } : {}) });
}
