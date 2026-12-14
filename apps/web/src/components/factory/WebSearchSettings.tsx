// Settings → Agent → Web search: what the agent's web_search uses (src/mcp/webSearch.ts). Built in
// needs no key. Exa and Tavily take a sign-in (src/mcp/searchSignIn.ts) or a pasted key. Both
// stay in this browser only.
import { useEffect, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { SecretInput } from "@/components/ui/secret-input";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";
import { ExternalLink } from "@/components/ui/text-link";
import { useReachBlocked } from "@/deploy/reach";
import { onSearchSignIn, searchSignedIn, searchSignIn, searchSignOut, type SearchService } from "@/mcp/searchSignIn";
import { loadSearchSettings, saveSearchSettings, SEARCH_PROVIDERS, type SearchSettings } from "@/mcp/webSearch";
import { messageOf } from "@/ui/oauth/core";

/** The last reach answer, so Tavily's button doesn't pop in each time the pane opens. */
let reachKnown = false;

/** embedded: inside the Agent page's tabs, which name it, so only the one-line note shows. */
export function WebSearchSettings({ embedded = false }: { embedded?: boolean }) {
  const [s, setS] = useState<SearchSettings>(loadSearchSettings);
  const update = (patch: Partial<SearchSettings>) => setS((cur) => { const next = { ...cur, ...patch }; saveSearchSettings(next); return next; });
  const p = SEARCH_PROVIDERS.find((x) => x.id === s.provider)!;
  const service = s.provider === "builtin" ? null : s.provider;
  const signedIn = useSignedIn(service);
  // Tavily's signed-in search goes to a server that blocks browser tabs: offered only when the
  // extension or a paired Relay can reach it.
  const { ok } = useReachBlocked(service === "tavily");
  useEffect(() => { if (ok !== undefined) reachKnown = ok; }, [ok]);
  const canSignIn = service === "exa" || (service === "tavily" && (ok ?? reachKnown));

  return (
    <FieldGroup>
      <PageHeader title={embedded ? undefined : "Web search"} description="How the agent searches the web. Works without a key." />
      <Field>
        <FieldLabel id="search-with">Search with</FieldLabel>
        <Segmented
          aria-labelledby="search-with"
          value={s.provider}
          onValueChange={(id) => update({ provider: id, apiKey: id === s.provider ? s.apiKey : "" })}
          options={SEARCH_PROVIDERS.map((x) => ({ value: x.id, label: x.label }))}
          className="max-sm:grid-cols-1"
        />
        <FieldDescription>{p.note}</FieldDescription>
      </Field>
      {service && signedIn === true && (
        <Field>
          <SignedInRow key={service} service={service} label={p.label} />
          {service === "tavily" && ok === false && <FieldDescription>Searching Tavily needs Noveo Relay or the browser extension.</FieldDescription>}
        </Field>
      )}
      {service && signedIn === false && (
        <>
          {canSignIn && <SignInButton key={service} service={service} label={p.label} />}
          {canSignIn && <FieldSeparator>or paste a key</FieldSeparator>}
          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="search-key">{p.label} API key</FieldLabel>
              {p.keyUrl && <ExternalLink href={p.keyUrl}>Get a key</ExternalLink>}
            </div>
            <SecretInput id="search-key" value={s.apiKey} onChange={(e) => update({ apiKey: e.target.value })} />
            <FieldDescription>Stays in this browser.{!s.apiKey.trim() && ` Until you ${canSignIn ? "sign in or add one" : "add one"}, Built in is used.`}</FieldDescription>
          </Field>
        </>
      )}
    </FieldGroup>
  );
}

/** Whether this browser holds a sign-in for the service; undefined while it is read. */
function useSignedIn(service: SearchService | null): boolean | undefined {
  const [state, setState] = useState<{ service: SearchService | null; signedIn?: boolean }>({ service });
  useEffect(() => {
    if (!service) return;
    let live = true;
    const read = () => void searchSignedIn(service).then((v) => live && setState({ service, signedIn: v }), () => live && setState({ service, signedIn: false }));
    read();
    const off = onSearchSignIn(service, read);
    return () => { live = false; off(); };
  }, [service]);
  return state.service === service ? state.signedIn : undefined;
}

function SignInButton({ service, label }: { service: SearchService; label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // Runs inside the click: the sign-in window opens before any await, or it is blocked as a pop-up.
  function begin() {
    setError(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    searchSignIn(service, ctl.signal)
      .catch((e: unknown) => { if (!ctl.signal.aborted && (e as Error)?.name !== "AbortError") setError(messageOf(e)); })
      .finally(() => { if (abort.current === ctl) { abort.current = null; setBusy(false); } });
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className="w-full gap-2" disabled={busy} onClick={begin}>
        {busy && <Spinner />} Sign in with {label}
      </Button>
      {busy && (
        <p className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Finish signing in at {label}.</span>
          <Button size="inline" type="button" variant="quiet" onClick={cancel}>Cancel</Button>
        </p>
      )}
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-0.5 size-3 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

function SignedInRow({ service, label }: { service: SearchService; label: string }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex h-9 items-center gap-2 text-ui">
      <StatusDot tone="ok" />
      <span className="min-w-0 truncate">Signed in to {label}</span>
      <span className="flex-1" />
      {confirm ? (
        <span className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => void searchSignOut(service)}>Forget sign-in</Button>
          <Button size="xs" variant="ghost" onClick={() => setConfirm(false)}>Keep</Button>
        </span>
      ) : (
        <Button size="xs" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => setConfirm(true)}>Forget</Button>
      )}
    </div>
  );
}
