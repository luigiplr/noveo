import { useCallback, useEffect, useState } from "react";
import ExternalLink from "lucide-react/icons/external-link";
import { Button } from "@/components/ui/button";
import { buyCredits, dollars, getCredits, onBillingReturn, openBillingPortal, upgradeToPro, type Credits } from "@/account/billing";
import { useAccount } from "@/account/session";
import { Spinner } from "@/components/ui/spinner";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

const PRO_MONTHLY = 20_000_000;

/** Settings › Plan and credits. Free has every feature and 3 sites; Pro adds credits and more hosting. */
export function BillingSettings() {
  const user = useAccount((s) => s.user);
  const [c, setC] = useState<Credits | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => { void getCredits().then(setC); }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  useEffect(() => onBillingReturn(load), [load]);

  async function run(step: string, fn: () => Promise<unknown>) {
    setBusy(step);
    setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  if (!user) return <p className="text-ui text-muted-foreground">Sign in on the Noveo page first.</p>;
  if (c === undefined) return <Skeleton className="h-40 rounded-lg" />;
  if (c === null) return <p className="text-ui text-muted-foreground">Billing isn't available right now. Try again in a minute.</p>;

  const total = c.monthly + c.topup;
  const cap = c.pro ? Math.max(PRO_MONTHLY, total) : Math.max(total, 1);
  return (
    <div className="max-w-xl space-y-6">
      <div className="flex items-center gap-3 pr-8">
        <h2 className="flex-1 text-title font-medium tracking-tight">Plan and credits</h2>
        {c.pro && (
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void run("portal", openBillingPortal)}>
            Billing portal <ExternalLink className="size-3 text-muted-foreground" />
          </Button>
        )}
      </div>

      <section className="space-y-3 rounded-lg border p-4">
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tracking-tight">{dollars(total)}</span>
          <span className="text-xs text-muted-foreground">
            left{c.pro ? ` · $20 a month with Pro${c.resetsAt ? `, resets ${new Date(c.resetsAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}` : ""}
          </span>
        </div>
        <div role="meter" aria-label="Credits left" aria-valuemin={0} aria-valuemax={cap} aria-valuenow={total} className="h-2.5 rounded-full bg-muted">
          <div className="h-2.5 rounded-full bg-agent transition-[width]" style={{ width: `${Math.min(100, (total / cap) * 100)}%` }} />
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="pr-1 text-xs font-medium">Add credits</span>
          {c.topups.map((d) => (
            <Button key={d} variant="outline" size="sm" disabled={!!busy} onClick={() => void run(`top:${d}`, () => buyCredits(d))}>
              {busy === `top:${d}` && <Spinner />} ${d}
            </Button>
          ))}
        </div>
      </section>

      <section className="grid gap-2.5 sm:grid-cols-2">
        <div className={`space-y-1 rounded-lg border p-3.5 ${c.pro ? "" : "border-foreground/30 bg-accent/50"}`}>
          <div className="flex items-center gap-2"><span className="flex-1 text-ui font-semibold">Free</span>{!c.pro && <Badge variant="outline" className="text-muted-foreground">Current</Badge>}</div>
          <p className="text-lg font-semibold">$0</p>
          <p className="text-xs text-muted-foreground">Every feature, always</p>
          <p className="text-xs text-muted-foreground">Your own keys and hosts</p>
          <p className="text-xs text-muted-foreground">3 sites on noveo.site</p>
        </div>
        <div className={`space-y-1 rounded-lg border p-3.5 ${c.pro ? "border-foreground/30 bg-accent/50" : ""}`}>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-ui font-semibold">Pro</span>
            {c.pro ? <Badge variant="outline" className="text-muted-foreground">Current</Badge> : (
              <Button size="xs" disabled={!!busy} onClick={() => void run("pro", upgradeToPro)}>{busy === "pro" && <Spinner className="size-3" />} Upgrade</Button>
            )}
          </div>
          <p className="text-lg font-semibold">$20<span className="text-xs font-normal text-muted-foreground"> a month</span></p>
          <p className="text-xs text-muted-foreground">$20 of credits a month, no key needed</p>
          <p className="text-xs text-muted-foreground">10 sites on noveo.site, no badge</p>
        </div>
      </section>

      {c.usage.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-ui font-medium">This month</h3>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 text-muted-foreground"><tr><th className="px-3.5 py-2 text-left font-medium">Model</th><th className="px-3.5 py-2 text-right font-medium">Requests</th><th className="px-3.5 py-2 text-right font-medium">Cost</th></tr></thead>
              <tbody className="divide-y">
                {c.usage.map((u) => (
                  <tr key={u.model}><td className="px-3.5 py-2">{u.model}</td><td className="px-3.5 py-2 text-right font-mono">{u.requests}</td><td className="px-3.5 py-2 text-right font-mono">{dollars(u.micros)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Credits pay for models used through Noveo, at the provider's price. Your prompts and replies aren't stored, by us, Cloudflare or the model provider. Everything works on Free with your own key or sign-in.</p>
    </div>
  );
}
