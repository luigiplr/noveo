// Settings → Backend (and /backend): a Supabase or Neon project for the open app in one step.
// Sign in (BackendSignIn.tsx) or paste a token; either stays in this browser
// (src/backend/credential.ts), and src/backend/connect.ts does the rest.
import { useEffect, useRef, useState } from "react";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Check from "lucide-react/icons/check";
import ExternalLink from "lucide-react/icons/external-link";
import LogOut from "lucide-react/icons/log-out";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BACKEND_EVENT, connectNeon, connectSupabase, currentLink, disconnect, saveToken } from "@/backend/connect";
import { BACKEND_TOKEN_EVENT, freshToken, loadCredential, type BackendCredential } from "@/backend/credential";
import { dashboardUrl, generatePassword, PROVIDER_LABEL, TOKEN_URL, type BackendLink, type BackendProvider } from "@/backend/format";
import { SUPABASE_REGIONS } from "@/backend/supabase";
import { linuxReady, useFactory } from "@/ui/factory";
import { ProviderIcon } from "./ProviderIcon";
import { BackendSignIn } from "./BackendSignIn";
import { Spinner } from "@/components/ui/spinner";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";

type Org = { id: string; name: string };
type Project = { id: string; name: string };
const NEW = "__new__";

/** The open project's backend, live: undefined while it loads. */
function useLink(): BackendLink | null | undefined {
  const projectId = useFactory((s) => s.projectId);
  const [link, setLink] = useState<BackendLink | null | undefined>(undefined);
  useEffect(() => {
    const read = () => void currentLink().then(setLink);
    read();
    window.addEventListener(BACKEND_EVENT, read);
    return () => window.removeEventListener(BACKEND_EVENT, read);
  }, [projectId]);
  return link;
}

export function BackendSettings() {
  const link = useLink();
  return (
    <div data-ph-mask className="space-y-4">
      <h2 className="pr-8 text-title font-medium tracking-tight">Backend</h2>
      {link === undefined ? <Skeleton className="h-12 rounded-lg" /> : link ? <Connected link={link} /> : <Connect />}
    </div>
  );
}

function Connected({ link }: { link: BackendLink }) {
  const [busy, setBusy] = useState(false);
  async function leave() {
    setBusy(true);
    try { await disconnect(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5">
        <ProviderIcon id={link.provider} className="size-4" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-ui font-medium">Connected to {link.name}</p>
          <p className="truncate text-xs text-muted-foreground">{PROVIDER_LABEL[link.provider]} · keys in .env.local</p>
        </div>
        <Button asChild variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs">
          <a href={dashboardUrl(link)} target="_blank" rel="noopener">Open dashboard <ArrowUpRight className="size-3.5" /></a>
        </Button>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" disabled={busy} onClick={() => void leave()}>
          {busy ? <Spinner /> : <LogOut className="size-3.5" />} Disconnect
        </Button>
      </div>
      <p className="text-2xs leading-relaxed text-muted-foreground">
        .env.local stays out of Git. Disconnecting removes the keys and keeps the {PROVIDER_LABEL[link.provider]} project.
        {/* postgres.js needs raw TCP, which the guest has only through the Relay's Wisp server. */}
        {link.provider === "neon" && " Your app in Linux reaches Neon once Noveo Relay is paired."}
      </p>
    </div>
  );
}

function Connect() {
  const [provider, setProvider] = useState<BackendProvider>("supabase");
  const [account, setAccount] = useState<BackendCredential | null | undefined>(undefined); // undefined while it loads
  const [draft, setDraft] = useState("");
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [org, setOrg] = useState("");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [pick, setPick] = useState(NEW);
  const [name, setName] = useState("");
  const [region, setRegion] = useState<string>("americas");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const appName = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "");

  useEffect(() => () => abort.current?.abort(), []);
  // The app's name fills an empty name field.
  const [namedFrom, setNamedFrom] = useState<string | null>(null);
  if (namedFrom !== appName) {
    setNamedFrom(appName);
    setName((n) => n || appName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "my-app");
  }

  // Another provider starts over.
  const chooseProvider = (p: BackendProvider) => {
    if (p !== provider) { setAccount(undefined); setOrgs(null); setProjects(null); setError(null); setPick(NEW); }
    setProvider(p);
  };
  // The saved token or sign-in, read again when one is saved, renewed or forgotten.
  useEffect(() => {
    let live = true;
    const read = () => void loadCredential(provider).then((c) => { if (live) setAccount(c); });
    read();
    window.addEventListener(BACKEND_TOKEN_EVENT, read);
    return () => { live = false; window.removeEventListener(BACKEND_TOKEN_EVENT, read); };
  }, [provider]);
  // Changes with a new sign-in or token, not when a sign-in renews, so the lists don't reload then.
  const accountKey = !account ? "" : account.signedIn ? "signed-in" : `token:${account.token}`;
  // Its organisations, then their projects.
  useEffect(() => {
    if (!accountKey) return;
    let live = true;
    void (async () => {
      try {
        const token = await freshToken(provider);
        const list: Org[] = provider === "supabase"
          ? (await (await import("@/backend/supabase")).supabaseOrgs(token)).map((o) => ({ id: o.slug, name: o.name }))
          : await (await import("@/backend/neon")).neonOrgs(token);
        if (!live) return;
        setOrgs(list);
        setOrg((o) => (list.some((x) => x.id === o) ? o : list[0]?.id ?? ""));
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [accountKey, provider]);
  useEffect(() => {
    if (!accountKey || !orgs) return;
    let live = true;
    // oxlint-disable-next-line react/set-state-in-effect -- the old list goes while the new one loads
    setProjects(null);
    void (async () => {
      try {
        const token = await freshToken(provider);
        const list: Project[] = provider === "supabase"
          ? (await (await import("@/backend/supabase")).supabaseProjects(token)).filter((p) => !org || !p.organization_slug || p.organization_slug === org).map((p) => ({ id: p.ref, name: p.name }))
          : await (await import("@/backend/neon")).neonProjects(token, org || undefined);
        if (live) setProjects(list);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [accountKey, orgs, org, provider]);

  async function saveKey() {
    setError(null);
    await saveToken(provider, draft);
    setDraft("");
  }
  async function forgetKey() {
    setOrgs(null); setProjects(null); setError(null);
    await saveToken(provider, "");
  }

  async function connect() {
    if (!account) return;
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setError(null);
    try {
      const token = await freshToken(provider);
      setStep("Starting Linux");
      await linuxReady;
      const existing = projects?.find((p) => p.id === pick);
      if (provider === "supabase") {
        const sb = await import("@/backend/supabase");
        let link: BackendLink;
        if (existing) link = { provider, id: existing.id, name: existing.name };
        else {
          setStep("Creating the project");
          const dbPass = generatePassword();
          const made = await sb.createSupabaseProject(token, { name: name.trim(), org, region, dbPass });
          link = { provider, id: made.ref, name: made.name, dbPassword: dbPass };
        }
        await connectSupabase(token, link, setStep, ctl.signal);
      } else {
        const neon = await import("@/backend/neon");
        let p = existing;
        if (!p) { setStep("Creating the project"); p = await neon.createNeonProject(token, name.trim(), org || undefined); }
        await connectNeon(token, { provider, id: p.id, name: p.name }, setStep);
      }
      toast.success(`${PROVIDER_LABEL[provider]} is connected`);
    } catch (e) {
      if (!ctl.signal.aborted) setError((e as Error).message);
    } finally {
      if (abort.current === ctl) setStep(null);
    }
  }

  const busy = step !== null;
  const creating = pick === NEW;
  return (
    <div className="space-y-4">
      <Segmented
        size="sm"
        aria-label="Provider"
        disabled={busy}
        value={provider}
        onValueChange={chooseProvider}
        options={(["supabase", "neon"] as const).map((p) => ({ value: p, label: <><ProviderIcon id={p} className="size-3.5" /> {PROVIDER_LABEL[p]}</> }))}
      />

      {account === undefined ? (
        <Skeleton className="h-8 rounded-md" />
      ) : !account ? (
        <div className="space-y-2">
          <BackendSignIn provider={provider} />
          <div className="flex gap-1.5">
            <Input
              type="password" value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void saveKey(); }}
              placeholder={provider === "supabase" ? "sbp_…" : "napi_…"} autoComplete="off" spellCheck={false}
              aria-label={`${PROVIDER_LABEL[provider]} token`} className="h-8 flex-1 font-mono text-xs"
            />
            <Button size="sm" className="h-8" disabled={!draft.trim()} onClick={() => void saveKey()}>Continue</Button>
          </div>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            <TextLink className="inline-flex items-center gap-0.5" target="_blank" rel="noopener" href={TOKEN_URL[provider]}>
              {provider === "supabase" ? "Make an access token" : "Make an API key"} <ExternalLink className="size-2.5" />
            </TextLink>{" "}
            and paste it here. It stays in this browser.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
            <ProviderIcon id={provider} className="size-4" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-ui font-medium">{account.signedIn ? `Signed in to ${PROVIDER_LABEL[provider]}` : `${PROVIDER_LABEL[provider]} ${provider === "neon" ? "API key" : "token"}`}</p>
              <p className="truncate text-xs text-muted-foreground">Kept in this browser</p>
            </div>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" disabled={busy} onClick={() => void forgetKey()}>
              <LogOut className="size-3.5" /> Forget
            </Button>
          </div>
          {orgs && orgs.length > 1 && (
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">Organization</FieldLabel>
              <Select value={org} onValueChange={setOrg} disabled={busy}>
                <SelectTrigger className="h-8 w-full text-ui"><SelectValue /></SelectTrigger>
                <SelectContent>{orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">Project</FieldLabel>
            <Select value={pick} onValueChange={setPick} disabled={busy || !projects}>
              <SelectTrigger className="h-8 w-full text-ui">{projects ? <SelectValue /> : <span className="text-muted-foreground">Loading…</span>}</SelectTrigger>
              <SelectContent>
                <SelectItem value={NEW}>New project</SelectItem>
                {projects?.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {creating && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel className="text-xs text-muted-foreground">Name</FieldLabel>
                <Input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-8 text-ui" spellCheck={false} />
              </Field>
              {provider === "supabase" && (
                <Field>
                  <FieldLabel className="text-xs text-muted-foreground">Region</FieldLabel>
                  <Select value={region} onValueChange={setRegion} disabled={busy}>
                    <SelectTrigger className="h-8 w-full text-ui"><SelectValue /></SelectTrigger>
                    <SelectContent>{SUPABASE_REGIONS.map((r) => <SelectItem key={r.code} value={r.code}>{r.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" className="h-8 gap-1.5" disabled={busy || !projects || (creating && (!name.trim() || (provider === "supabase" && !org)))} onClick={() => void connect()}>
              {busy ? <Spinner /> : <Check className="size-3.5" />} {busy ? step : "Connect"}
            </Button>
          </div>
          {creating && provider === "supabase" && <p className="text-2xs text-muted-foreground">A new project takes a minute or two to start.</p>}
        </div>
      )}
      {error && <p className="text-xs whitespace-pre-wrap text-destructive">{error}</p>}
    </div>
  );
}

