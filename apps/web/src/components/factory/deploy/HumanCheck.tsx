// Turnstile, Cloudflare's check that a person is there (worker/sites/turnstile.ts checks the token):
// in Publish before a free account's first publish of a new name.noveo.site, and on the terms step,
// which starts the browser's anonymous account. The server says whether it's asked, with the site
// key: GET /api/sites `turnstile` for Publish (null for Pro), GET /api/human for the terms; null
// before the owner sets Turnstile up. The widget's code and Cloudflare's script load only when it shows.
import { lazy, Suspense, useEffect, useState } from "react";
import { useTheme } from "@/ui/theme";

/** The widget's action; the server refuses a token made for any other (worker/sites/turnstile.ts TURNSTILE_ACTION, TERMS_ACTION). */
type Action = "publish" | "terms";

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

/** The terms step's site key: a string when the check is asked, null when it isn't (or can't be read), undefined while it's being read. */
let termsKey: Promise<string | null> | null = null;
export function useTermsSiteKey(): string | null | undefined {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    // A failed read isn't kept: the next terms step asks again rather than skipping the check for good.
    void (termsKey ??= fetch("/api/human", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ siteKey?: string | null }>) : Promise.reject(new Error(`answered ${r.status}`))))
      .then((b) => b.siteKey ?? null, (e: unknown) => { termsKey = null; throw e; }))
      .then((k) => { if (live) setKey(k); }, () => { if (live) setKey(null); });
    return () => { live = false; };
  }, []);
  return key;
}

/** The check itself. `onToken` gets a token once it passes, and null when it expires or fails. */
export function HumanCheck({ siteKey, onToken, action = "publish" }: { siteKey: string; onToken: (token: string | null) => void; action?: Action }) {
  const { resolved } = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-1.5">
      {/* Turnstile's box is 65 px tall: held open so nothing moves when it arrives. */}
      <div className="min-h-[65px]">
        <Suspense fallback={null}>
          <Turnstile
            siteKey={siteKey}
            options={{ action, theme: resolved, size: "flexible", refreshExpired: "auto" }}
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
