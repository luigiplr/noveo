// A project's deploy variables, read from this browser: its secrets (src/secrets.ts, in the
// kv store) and Deploy's database URL field (./store), merged by ./envVars. Nothing here
// touches the guest, so the deploy dialog and the Publish button can ask cheaply.
import { useEffect, useState } from "react";
import { secretsKey } from "@/secretsFormat";
import { kv } from "@/ui/kv";
import { envNames, mergeDeployEnv, type DeployEnv } from "./envVars";
import { projectSecrets } from "./store";

export async function loadDeployEnv(projectId: string): Promise<DeployEnv> {
  const [secrets, field] = await Promise.all([
    kv.get<Record<string, string>>(secretsKey(projectId)).catch(() => undefined),
    projectSecrets.get(projectId).then((s) => s.databaseUrl, () => undefined),
  ]);
  return mergeDeployEnv(secrets, field);
}

/** The names a deploy of the project would send, for the UI. `rev` re-reads them. */
export function useDeployEnvNames(projectId: string | null, rev?: unknown): string[] {
  const [names, setNames] = useState<string[]>([]);
  // No project: no names, reset while rendering rather than in an effect.
  if (!projectId && names.length) setNames([]);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    void loadDeployEnv(projectId).then((e) => live && setNames(envNames(e.env)), () => live && setNames([]));
    return () => { live = false; };
  }, [projectId, rev]);
  return names;
}
