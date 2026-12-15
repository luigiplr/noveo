// Project settings › Backend, under the link: a database for each environment. Production is the
// linked project; Preview and Development each get their own on request (a Neon branch, or a
// Supabase branch or second project, src/backend/envDb.ts) or share production's. This tab's dev
// server can use Development's, so the agent's changes reach production only through a publish.
import { useEffect, useState } from "react";
import Database from "lucide-react/icons/database";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { dashboardUrl, PROVIDER_LABEL, type BackendLink } from "@/backend/format";
import { BACKEND_EVENT, readLink } from "@/backend/link";
import { ENV_LABEL } from "@/deploy/sites";
import { cn } from "@/ui/utils";

type Env = "preview" | "development";

function useLink(projectId: string) {
  const [link, setLink] = useState<BackendLink | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const read = () => void readLink(projectId).then((l) => live && setLink(l));
    read();
    window.addEventListener(BACKEND_EVENT, read);
    return () => { live = false; window.removeEventListener(BACKEND_EVENT, read); };
  }, [projectId]);
  return link;
}

export function EnvDatabases({ projectId, current }: { projectId: string; current: boolean }) {
  const link = useLink(projectId);
  const [busy, setBusy] = useState<string | null>(null);
  const [step, setStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (link === undefined) return <div className="h-24" />;
  if (!link) return <p className="text-xs text-muted-foreground">Link Supabase or Neon above, and each site's environment can have a database of its own.</p>;

  const act = async (key: string, fn: (m: typeof import("@/backend/envDb")) => Promise<unknown>) => {
    setBusy(key); setError(null); setStep("");
    try { await fn(await import("@/backend/envDb")); } catch (e) { setError((e as Error).message); } finally { setBusy(null); setStep(""); }
  };
  const label = PROVIDER_LABEL[link.provider];

  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 text-ui font-medium">Databases by environment</h3>
        <a href={dashboardUrl(link)} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground">Open in {label}</a>
      </div>
      <div className="divide-y rounded-lg border">
        <EnvRow env="production" name={link.name} note="The linked project" />
        {(["preview", "development"] as const).map((env: Env) => {
          const db = link.envs?.[env];
          return (
            <EnvRow key={env} env={env} name={db?.name} note={db ? (db.provider === "neon" ? "Neon branch of production" : "Supabase, its own") : "Shares production's"}>
              {busy === env ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner className="size-3" /> {step || "Working"}</span>
              ) : db ? (
                <>
                  {db.provider === "neon" && <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => void act(env, (m) => m.resetEnvDb(projectId, env))}>Copy production data</Button>}
                  <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => void act(env, (m) => m.removeEnvDb(projectId, env))}>Remove</Button>
                </>
              ) : (
                <Button size="xs" variant="outline" disabled={!!busy} onClick={() => void act(env, (m) => m.createEnvDb(projectId, env, setStep))}>Give it its own</Button>
              )}
            </EnvRow>
          );
        })}
      </div>
      {link.envs?.development && (
        <label className={cn("flex items-center gap-2.5 pt-1 text-ui", !current && "opacity-60")}>
          <Switch checked={link.tab === "development"} disabled={!current || !!busy} onCheckedChange={(on) => void act("tab", (m) => m.pointTabAt(projectId, on ? "development" : "production"))} />
          <span className="flex-1">This tab uses Development's database</span>
          {!current && <span className="text-xs text-muted-foreground">Open the project to switch</span>}
        </label>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Publishing runs the app's new migrations on the site's own database first. A site without its own uses production's, and only a production publish migrates it.</p>
    </section>
  );
}

function EnvRow({ env, name, note, children }: { env: "production" | Env; name?: string; note: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-3.5 py-2">
      <Database className="size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="text-ui">{ENV_LABEL[env]}{name ? <span className="font-mono text-xs text-muted-foreground"> · {name}</span> : null}</p>
        <p className="truncate text-xs text-muted-foreground">{note}</p>
      </div>
      {children}
    </div>
  );
}
