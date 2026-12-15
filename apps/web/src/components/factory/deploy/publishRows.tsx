// Two rows of the Publish flow (./PublishWizard) kept from the first Publish dialog: the live
// site's database URL, and the note that a host needs Noveo Relay (or the extension) first.
import { useEffect, useState } from "react";
import Database from "lucide-react/icons/database";
import { EXTENSION_OFFERED } from "@/extension";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { targetOf, type ProviderId } from "@/deploy";
import { projectSecrets } from "@/deploy/store";
import { exec } from "@/linux";

/** The host of a Postgres URL, to show instead of the URL (which holds the password). */
function dbHost(url: string) {
  try { return new URL(url.replace(/^postgres(ql)?:/, "http:")).hostname; } catch { return "Postgres"; }
}

/**
 * The live site's database (packages/guest/skills/database): here the app uses the local PGlite
 * (src/db/guestDb.ts), live it uses this URL, set as DATABASE_URL on the host. It's kept with
 * the deploy tokens, not the project's secrets, so next dev here stays on the local database.
 * Shown once the app has a database. A DATABASE_URL in the project's secrets wins over it
 * (src/deploy/envVars.ts).
 */
export function DatabaseRow({ projectId, linuxReady, fromSecrets, onChange }: { projectId: string; linuxReady: boolean; fromSecrets: boolean; onChange: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [uses, setUses] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void projectSecrets.get(projectId).then((s) => live && setUrl(s.databaseUrl ?? null), () => live && setUrl(null));
    return () => { live = false; };
  }, [projectId]);
  useEffect(() => {
    if (!linuxReady) return;
    let live = true;
    void exec("test -f lib/db.js", 10_000).then((r) => live && setUses(r.code === 0), () => {});
    return () => { live = false; };
  }, [projectId, linuxReady]);

  // With no URL here, a DATABASE_URL in the project's secrets (a connected Neon) is the one sent.
  if (url === undefined || (!url && !editing && (!uses || fromSecrets))) return null;
  const save = async (next: string | null) => {
    const v = next?.trim() ?? "";
    if (v && !/^postgres(ql)?:\/\/\S+$/.test(v)) { setError("That isn't a Postgres URL."); return; }
    await projectSecrets.set(projectId, { databaseUrl: v || undefined });
    setUrl(v || null);
    setEditing(false);
    setDraft("");
    setError(null);
    onChange();
  };

  if (editing) {
    return (
      <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); void save(draft); }}>
        <div className="flex gap-2">
          <Input
            aria-label="Database URL"
            type="password"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            placeholder="postgres://…"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <Button type="submit" variant="outline" disabled={!draft.trim()}>Save</Button>
          <Button type="button" variant="ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : <p className="text-xs text-muted-foreground">Neon, Supabase or any Postgres. It stays in this browser.</p>}
      </form>
    );
  }
  return (
    <div className="flex h-8 items-center gap-2.5 text-ui">
      <Database className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0">Database</span>
      <span className="flex-1" />
      {url ? (
        <>
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{dbHost(url)}</span>
          <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => setEditing(true)}>Change</Button>
          <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => void save(null)}>Remove</Button>
        </>
      ) : (
        <>
          <span className="min-w-0 truncate text-xs text-warn">Needed for the live site</span>
          <Button size="xs" variant="outline" className="shrink-0" onClick={() => setEditing(true)}>Add URL</Button>
        </>
      )}
    </div>
  );
}

/**
 * A target whose API answers servers only, before the extension or a Relay is there to call it.
 * The band above draws the route (launchField.ts "bridge"); this says it in words, and that a
 * running Relay is picked up on its own (useReachBlocked pairs it).
 */
export function BridgePanel({ provider }: { provider: ProviderId }) {
  const label = targetOf(provider).label;
  return (
    <div className="space-y-2.5 rounded-lg border px-3.5 py-3">
      <div className="space-y-1">
        <p className="text-ui font-medium">Send it through your computer</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {label}'s API doesn't answer browser tabs.{" "}
          {EXTENSION_OFFERED
            ? "Noveo Relay, a small menu bar app, or the Noveo Network extension sends the deploy from your own computer instead."
            : "Noveo Relay, a small menu bar app, sends the deploy from your own computer instead."}{" "}
          Nothing goes through our servers.
        </p>
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner className="size-3" /> {EXTENSION_OFFERED ? "Looking for either one" : "Looking for Noveo Relay"}. It connects as soon as it's running.
      </p>
    </div>
  );
}

