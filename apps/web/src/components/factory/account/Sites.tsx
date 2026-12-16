import { useEffect, useState } from "react";
import ExternalLink from "lucide-react/icons/external-link";
import Trash2 from "lucide-react/icons/trash";
import { Button } from "@/components/ui/button";
import { ago } from "@/deploy/publishPlan";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { PRO_LIVE } from "@/account/session";

type Site = { name: string; kind: "static" | "worker" | null; projectName: string | null; updatedAt: number; url: string };

/** Settings › Noveo › Sites: what this account publishes on noveo.site (worker/sites/api.ts). */
export function Sites() {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [pro, setPro] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    return fetch("/api/sites", { credentials: "same-origin" })
      .catch(() => null)
      .then((r) => (r?.ok ? (r.json() as Promise<{ sites: Site[]; pro: boolean; hosting?: { sites: number } | null }>) : null))
      .then((body) => {
        setSites(body?.sites ?? []);
        setPro(!!body?.pro);
        setLimit(body?.hosting?.sites ?? null);
      });
  }
  useEffect(() => { void load(); }, []);

  async function remove(name: string) {
    setBusy(name);
    setError(null);
    const r = await fetch(`/api/sites/${name}`, { method: "DELETE", credentials: "same-origin" }).catch(() => null);
    if (!r?.ok) setError(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't delete it. Try again.");
    setBusy(null);
    setConfirm(null);
    await load();
  }

  if (sites === null) return <Skeleton className="h-16 rounded-lg" />;
  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 text-ui font-medium">Sites</h3>
        <span className="text-xs text-muted-foreground">{PRO_LIVE && pro ? "Pro" : limit ? `${PRO_LIVE ? "Free · " : ""}${sites.length} of ${limit}` : PRO_LIVE ? "Hosting comes with Pro" : null}</span>
      </div>
      {sites.length ? (
        <div className="divide-y rounded-lg border">
          {sites.map((s) => (
            <div key={s.name} className="flex h-13 items-center gap-2.5 px-3.5">
              <span className={`size-1.5 shrink-0 rounded-full ${s.kind ? "bg-ok" : "bg-muted-foreground/40"}`} />
              <div className="min-w-0 flex-1">
                <a href={s.url} target="_blank" rel="noopener" className="block truncate font-mono text-xs font-medium hover:underline">{s.url.replace(/^https:\/\//, "")}</a>
                <p className="truncate text-xs text-muted-foreground">{[s.projectName, s.kind ? `updated ${ago(s.updatedAt)}` : "not published yet", s.kind === "worker" && "with server"].filter(Boolean).join(" · ")}</p>
              </div>
              {confirm === s.name ? (
                <>
                  <Button variant="ghost" size="xs" onClick={() => setConfirm(null)}>Keep</Button>
                  <Button variant="destructive" size="xs" disabled={busy === s.name} onClick={() => void remove(s.name)}>{busy === s.name && <Spinner className="size-3" />} Take down</Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="icon-xs" asChild aria-label={`Open ${s.name}`}><a href={s.url} target="_blank" rel="noopener"><ExternalLink /></a></Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Delete ${s.name}`} onClick={() => setConfirm(s.name)}><Trash2 /></Button>
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border px-3.5 py-3 text-xs text-muted-foreground">Nothing published yet. Pick Noveo in Publish.</p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </section>
  );
}
