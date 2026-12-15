// Turnstile, Cloudflare's check that a person is there, in Publish before a free account's first
// publish of a new name.noveo.site (worker/sites/turnstile.ts checks the token). The server says
// whether it's asked, with the site key: GET /api/sites `turnstile`, null for Pro, or before the
// owner sets Turnstile up. The widget's code and Cloudflare's script load only when it shows.
import { lazy, Suspense, useEffect, useState } from "react";
import { useTheme } from "@/ui/theme";

/** The widget's action; the server refuses a token made for any other (worker/sites/turnstile.ts TURNSTILE_ACTION). */
const ACTION = "publish";

const Turnstile = lazy(() => import("@marsidev/react-turnstile").then((m) => ({ default: m.Turnstile })));

type Gate = { siteKey: string | null; names: Set<string> };

/** Whether this account's new sites need the check, and the names it has already. Read again each time `enabled` turns on. */
export function useHumanGate(enabled: boolean): Gate | null {
  const [gate, setGate] = useState<Gate | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetch("/api/sites", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ sites?: { name: string }[]; turnstile?: string | null }>) : null))
      .catch(() => null)
      .then((body) => { if (live) setGate({ siteKey: body?.turnstile ?? null, names: new Set(body?.sites?.map((s) => s.name) ?? []) }); });
    return () => { live = false; };
  }, [enabled]);
  return gate;
}

/** The check itself. `onToken` gets a token once it passes, and null when it expires or fails. */
export function HumanCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string | null) => void }) {
  const { resolved } = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-1.5">
      {/* Turnstile's box is 65 px tall: held open so nothing moves when it arrives. */}
      <div className="min-h-[65px]">
        <Suspense fallback={null}>
          <Turnstile
            siteKey={siteKey}
            options={{ action: ACTION, theme: resolved, size: "flexible", refreshExpired: "auto" }}
            onSuccess={(token) => { setFailed(false); onToken(token); }}
            onExpire={() => onToken(null)}
            onError={() => { setFailed(true); onToken(null); }}
          />
        </Suspense>
      </div>
      {failed && <p className="text-xs text-destructive">The check didn't load. Reload the page and try again.</p>}
    </div>
  );
}
