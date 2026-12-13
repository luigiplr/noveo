// Settings → Backend (and /backend): a Supabase or Neon project for the open app in one step.
// The token is pasted (Supabase's OAuth needs a client secret a page can't keep) and stays in
// this browser; src/backend/connect.ts does the rest.
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ExternalLink, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BACKEND_EVENT, connectNeon, connectSupabase, currentLink, disconnect, savedToken, saveToken } from "@/backend/connect";
import { dashboardUrl, generatePassword, PROVIDER_LABEL, TOKEN_URL, type BackendLink, type BackendProvider } from "@/backend/format";
import { SUPABASE_REGIONS } from "@/backend/supabase";
import { linuxReady, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { ProviderIcon } from "./ProviderIcon";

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
    <div className="space-y-4">
      <h2 className="pr-8 text-[15px] font-medium tracking-tight">Backend</h2>
      {link === undefined ? <div className="h-12 animate-pulse rounded-lg bg-muted" /> : link ? <Connected link={link} /> : <Connect />}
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
          <p className="truncate text-[13px] font-medium">Connected to {link.name}</p>
          <p className="truncate text-xs text-muted-foreground">{PROVIDER_LABEL[link.provider]} · keys in .env.local</p>
        </div>
        <Button asChild variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs">
          <a href={dashboardUrl(link)} target="_blank" rel="noopener">Open dashboard <ArrowUpRight className="size-3.5" /></a>
        </Button>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" disabled={busy} onClick={() => void leave()}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />} Disconnect
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        .env.local stays out of Git. Disconnecting removes the keys and keeps the {PROVIDER_LABEL[link.provider]} project.
        {/* postgres.js needs raw TCP, which the guest has only through the Relay's Wisp server. */}
        {link.provider === "neon" && " Your app in Linux reaches Neon once Noveo Relay is paired."}
      </p>
    </div>
  );
}

function Connect() {
  const [provider, setProvider] = useState<BackendProvider>("supabase");
  const [token, setToken] = useState<string | null>(null); // saved token; null while it loads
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
  useEffect(() => { setName((n) => n || appName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "my-app"); }, [appName]);

  // A saved token: its organisations, then their projects.
  useEffect(() => {
    let live = true;
    setToken(null); setOrgs(null); setProjects(null); setError(null); setPick(NEW);
    void savedToken(provider).then((t) => { if (live) setToken(t); });
    return () => { live = false; };
  }, [provider]);
  useEffect(() => {
    if (!token) return;
    let live = true;
    (async () => {
      try {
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
  }, [token, provider]);
  useEffect(() => {
    if (!token || !orgs) return;
    let live = true;
    setProjects(null);
    (async () => {
      try {
        const list: Project[] = provider === "supabase"
          ? (await (await import("@/backend/supabase")).supabaseProjects(token)).filter((p) => !org || !p.organization_slug || p.organization_slug === org).map((p) => ({ id: p.ref, name: p.name }))
          : await (await import("@/backend/neon")).neonProjects(token, org || undefined);
        if (live) setProjects(list);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [token, orgs, org, provider]);

  async function saveKey() {
    setError(null);
    await saveToken(provider, draft);
    setToken(draft.trim());
    setDraft("");
  }
  async function forgetKey() {
    await saveToken(provider, "");
    setToken(""); setOrgs(null); setProjects(null); setError(null);
  }

  async function connect() {
    if (!token) return;
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setError(null);
    try {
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
      toast(`${PROVIDER_LABEL[provider]} is connected.`);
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
      <div role="radiogroup" aria-label="Provider" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
        {(["supabase", "neon"] as const).map((p) => (
          <button
            key={p} type="button" role="radio" aria-checked={provider === p} disabled={busy} onClick={() => setProvider(p)}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium outline-none transition-[color,background-color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50",
              provider === p ? "bg-background text-foreground shadow-xs ring-1 ring-border dark:bg-accent" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <ProviderIcon id={p} className="size-3.5" /> {PROVIDER_LABEL[p]}
          </button>
        ))}
      </div>

      {token === null ? (
        <div className="h-8 animate-pulse rounded-md bg-muted" />
      ) : !token ? (
        <div className="space-y-2">
          <div className="flex gap-1.5">
            <Input
              type="password" value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void saveKey(); }}
              placeholder={provider === "supabase" ? "sbp_…" : "napi_…"} autoComplete="off" spellCheck={false}
              aria-label={`${PROVIDER_LABEL[provider]} token`} className="h-8 flex-1 font-mono text-[12px]"
            />
            <Button size="sm" className="h-8" disabled={!draft.trim()} onClick={() => void saveKey()}>Continue</Button>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            <a className="inline-flex items-center gap-0.5 text-foreground underline underline-offset-2" target="_blank" rel="noopener" href={TOKEN_URL[provider]}>
              {provider === "supabase" ? "Make an access token" : "Make an API key"} <ExternalLink className="size-2.5" />
            </a>{" "}
            and paste it here. It stays in this browser.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orgs && orgs.length > 1 && (
            <Field label="Organization">
              <Select value={org} onValueChange={setOrg} disabled={busy}>
                <SelectTrigger className="h-8 w-full text-[13px]"><SelectValue /></SelectTrigger>
                <SelectContent>{orgs.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Project">
            <Select value={pick} onValueChange={setPick} disabled={busy || !projects}>
              <SelectTrigger className="h-8 w-full text-[13px]">{projects ? <SelectValue /> : <span className="text-muted-foreground">Loading…</span>}</SelectTrigger>
              <SelectContent>
                <SelectItem value={NEW}>New project</SelectItem>
                {projects?.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {creating && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <Input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-8 text-[13px]" spellCheck={false} />
              </Field>
              {provider === "supabase" && (
                <Field label="Region">
                  <Select value={region} onValueChange={setRegion} disabled={busy}>
                    <SelectTrigger className="h-8 w-full text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>{SUPABASE_REGIONS.map((r) => <SelectItem key={r.code} value={r.code}>{r.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" className="h-8 gap-1.5" disabled={busy || !projects || (creating && (!name.trim() || (provider === "supabase" && !org)))} onClick={() => void connect()}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} {busy ? step : "Connect"}
            </Button>
            {!busy && <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => void forgetKey()}>Use another token</button>}
          </div>
          {creating && provider === "supabase" && <p className="text-[11px] text-muted-foreground">A new project takes a minute or two to start.</p>}
        </div>
      )}
      {error && <p className="text-xs whitespace-pre-wrap text-destructive">{error}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[12.5px] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
