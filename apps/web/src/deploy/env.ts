// A site's deploy variables: the project's own (its .env.local, src/envFile.ts, read for the open
// project) and Deploy's database URL field (./store), then the site's environment's backend (its
// own Neon branch or Supabase project, else the linked one, src/backend/format.ts), then the
// site's own variables (./store siteVars), merged by ./envVars.
import { useEffect, useState } from "react";
import { readEnv } from "@/envFile";
import { openProjectId } from "@/linux";
import { backendVarsFor } from "@/backend/format";
import { readLink } from "@/backend/link";
import { envNames, layerEnv, mergeDeployEnv, type DeployEnv } from "./envVars";
import { projectSecrets, siteVars } from "./store";
import type { Site } from "./types";

export type SiteDeployEnv = DeployEnv & {
  /** The site's environment has no database of its own: it shares production's. */
  sharesProduction: boolean;
};

export async function loadDeployEnv(projectId: string, site?: Pick<Site, "id" | "env">): Promise<SiteDeployEnv> {
  const [secrets, field, link, own] = await Promise.all([
    // .env.local is in the open project's files; another project's isn't readable from here.
    openProjectId() === projectId ? readEnv().catch(() => undefined) : Promise.resolve(undefined),
    projectSecrets.get(projectId).then((s) => s.databaseUrl, () => undefined),
    readLink(projectId),
    site ? siteVars.get(projectId, site.id) : Promise.resolve(null),
  ]);
  const backend = link ? backendVarsFor(link, site?.env ?? "production") : null;
  return { ...layerEnv(mergeDeployEnv(secrets, field), backend?.vars ?? null, own), sharesProduction: !!backend && !backend.own };
}

/** The names a deploy of the site would send, for the UI. `rev` re-reads them. */
export function useDeployEnvNames(projectId: string | null, rev?: unknown, site?: Pick<Site, "id" | "env">): string[] {
  const [names, setNames] = useState<string[]>([]);
  // No project: no names, reset while rendering rather than in an effect.
  if (!projectId && names.length) setNames([]);
  const siteId = site?.id;
  const env = site?.env;
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    void loadDeployEnv(projectId, siteId && env ? { id: siteId, env } : undefined).then((e) => live && setNames(envNames(e.env)), () => live && setNames([]));
    return () => { live = false; };
  }, [projectId, rev, siteId, env]);
  return names;
}
