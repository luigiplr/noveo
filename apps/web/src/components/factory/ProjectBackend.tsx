// Project settings › Backend: the project's Supabase or Neon link (Settings › Backend's card, for
// the open project) and a database for each site's environment (./EnvDatabases).
import { BackendSettings } from "./BackendSettings";
import { EnvDatabases } from "./EnvDatabases";

export function ProjectBackend({ projectId, current }: { projectId: string; current: boolean }) {
  return (
    <div className="space-y-6">
      {current ? <BackendSettings /> : <p className="text-xs text-muted-foreground">Open the project to link or change its backend.</p>}
      <EnvDatabases projectId={projectId} current={current} />
    </div>
  );
}
