import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, KeyRound, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { PageHeader, SectionTitle } from "@/components/ui/page-header";
import { SecretInput } from "@/components/ui/secret-input";
import { Segmented } from "@/components/ui/segmented";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getState, updateSettings, useFactory } from "@/ui/factory";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { signedIn as chatgptSignedIn } from "@/ui/chatgpt";
import { configFor, latestModels, presetOf, problems, saveProviderConfig, type ModelSettings, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { ChatgptAccount } from "./ChatgptAccount";
import { NotificationSettings } from "./NotificationSettings";
import { OAuthAccount } from "./OAuthAccount";
import { oauthOf } from "@/ui/oauth";
import { listModels } from "@/ui/modelList";
import { GithubAccount } from "./GithubAccount";
import { AccountSettings } from "./account/AccountSettings";
import { BillingSettings } from "./account/BillingSettings";
import { ACCOUNTS_LIVE, PRO_LIVE } from "@/account/session";
import { ProviderIcon } from "./ProviderIcon";
import { ApertureSetup } from "./ApertureSetup";
import { NetworkSettings } from "./NetworkSettings";
import { AgentSettings } from "./AgentSettings";
import { LinuxSettings } from "./LinuxSettings";
import { BackendSettings } from "./BackendSettings";
import { PackagesSettings } from "./packages/PackagesSettings";
import { relayRequired } from "@/ui/modelNetwork";
import { onOwnersAi, useCollab } from "@/collab/session";
import { SetByOwner } from "./collab/SetByOwner";
import { MobilePicker, Rail, shortLabel, type Section } from "./SettingsNav";
import { BaseUrl, Callout, ChosenProvider, Headers, ModelField, ProviderGrid, QuickSignIn } from "./ModelSourceFields";

// Aperture lists hundreds of models under its own spelling; these are the current Claude
// ones, under the id spelling Aperture answers with (so libfx sees the model it asked for).
export const APERTURE_CLAUDE: Array<[listed: string, id: string]> = [
  ["claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"],
  ["claude-opus-5-5", "anthropic/claude-opus-5.5"],
  ["claude-haiku-5-5", "anthropic/claude-haiku-5.5"],
  ["claude-fable-5-2", "anthropic/claude-fable-5.2"],
];

/** Where Settings opens: "providers" (the API-key providers), "network", or "signin:<id>" (that sign-in started, its steps showing). */
export type SettingsPage = "providers" | "network" | "backend" | "packages" | "account" | "billing" | `signin:${string}`;

/** page "providers": opens on Model with the API-key providers showing (the welcome's "Use an API key instead"). */
export function SettingsDialog({ open, onOpenChange, page }: { open: boolean; onOpenChange: (o: boolean) => void; page?: SettingsPage }) {
  // The source really in use; a fresh visitor has none.
  const active = useFactory((s) => (s.settings.unset ? null : s.settings.preset));
  const [section, setSection] = useState<Section>("model");
  const [agentTab, setAgentTab] = useState("instructions");
  const [provider, setProvider] = useState<PresetId | null>(null);
  // Sign in with an account, or use an API key: only the chosen way's options show.
  const [via, setVia] = useState<"signin" | "key">("signin");
  // A copy-code sign-in chosen from its tile: it begins at once (OAuthAccount autoStart).
  const [autoStart, setAutoStart] = useState<PresetId | null>(null);
  // Opened for a sign-in alone (from the welcome): Settings stays out of sight behind it, and closes with it.
  const [signInOnly, setSignInOnly] = useState(false);
  const [draft, setDraft] = useState<ModelSettings>(() => getState().settings);
  const [advanced, setAdvanced] = useState(false);
  const [models, setModels] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [tried, setTried] = useState(false);
  const [, setTick] = useState(0); // re-render when the ChatGPT account changes

  /** Opens a provider's form (its saved settings, or the live ones when it is the active source). */
  function pick(id: PresetId) {
    setProvider(id);
    setSection("model");
    setTouched(new Set());
    setTried(false);
    setModels(null);
    setLoadError(null);
    setAdvanced(presetOf(id).group === "selfhosted");
    setDraft(id === getState().settings.preset ? getState().settings : configFor(id));
  }

  const select = (id: Section) => setSection(id);

  useEffect(() => {
    if (!open) return;
    // The form opens on the active source when it is an API-key or sign-in one; otherwise nothing is chosen.
    const s = getState().settings;
    // oxlint-disable-next-line react/set-state-in-effect -- opening sets the form from the settings store as it is now
    if (page === "network" || page === "backend" || page === "packages") { setProvider(null); setSection(page); return; }
    if (page === "account" && ACCOUNTS_LIVE) { setProvider(null); setSection("noveo"); return; }
    if (page === "billing" && PRO_LIVE) { setProvider(null); setSection("billing"); return; }
    setSignInOnly(!!page?.startsWith("signin:"));
    if (page?.startsWith("signin:")) { const id = page.slice(7) as PresetId; setVia("signin"); pick(id); setAutoStart(id); return; }
    setVia(page === "providers" || (!s.unset && presetOf(s.preset).group !== "signin") ? "key" : "signin");
    setAutoStart(null);
    if (!s.unset && presetOf(s.preset).group !== "selfhosted") pick(s.preset);
    else { setProvider(null); setSection("model"); setModels(null); setLoadError(null); setTouched(new Set()); setTried(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isProvider = section === "model";
  // In someone's session on their AI, only they change it.
  const locked = useCollab(onOwnersAi);
  const preset = presetOf(provider ?? "custom");
  // A provider whose form belongs to the other way stays chosen but out of sight until it is switched back.
  const chosen = isProvider && provider !== null && (presetOf(provider).group === "signin") === (via === "signin");
  const issues = chosen ? problems({ ...draft, unset: false }) : [];
  const blocking = issues.some((p) => p.level === "error");
  const touch = (f: string) => setTouched((t) => (t.has(f) ? t : new Set(t).add(f)));
  const errorOf = (f: "baseUrl" | "apiKey" | "model" | "account") =>
    tried || touched.has(f) ? issues.find((p) => p.field === f && p.level === "error")?.text : undefined;
  const notes = issues.filter((p) => !p.field);
  const patch = (p: Partial<ModelSettings>) => {
    setDraft((d) => ({ ...d, ...p }));
    if ("baseUrl" in p || "apiKey" in p || "network" in p) { setModels(null); setLoadError(null); }
  };

  // Models load on their own once the source can answer: a key in, a URL set, or signed in.
  const oauth = provider ? oauthOf(provider) : undefined;
  const signsIn = provider === "chatgpt" || !!oauth;
  const ready = chosen && (provider === "chatgpt" ? chatgptSignedIn() : oauth ? oauth.status().signedIn : preset.group !== "key" || draft.apiKey.trim().length > 8) && !issues.some((p) => p.field === "baseUrl");
  async function load() {
    setLoading(true);
    setLoadError(null);
    try {
      // Shared with the composer's model menu (src/ui/modelList.ts), which shows the same list.
      let ids = await listModels(draft);
      if (draft.preset === "aperture") {
        const curated = APERTURE_CLAUDE.filter(([l]) => ids.includes(l)).map(([, id]) => id);
        ids = [...curated, ...ids.filter((x) => !APERTURE_CLAUDE.some(([l]) => l === x))];
      }
      setModels(ids);
      if (!ids.length) setLoadError("No models listed.");
      // The model is chosen in the composer; a source with none set yet starts on its newest.
      else setDraft((d) => (d.model.trim() ? d : { ...d, model: latestModels(ids).latest[0]?.id ?? ids[0]! }));
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (!open || !ready || models || loading || loadError) return;
    const t = setTimeout(() => void load(), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, draft.apiKey, draft.baseUrl, draft.network, provider, models, loadError]);

  function use() {
    if (!isProvider) return onOpenChange(false);
    if (!chosen) return;
    if (blocking) { setTried(true); return; }
    const next = { ...draft, unset: false, headers: draft.headers.filter((h) => h.key.trim()) };
    updateSettings(next);
    saveProviderConfig(next);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("flex h-[min(780px,94vh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1040px,94vw)] sm:flex-row", signInOnly && "invisible")}>
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">Model source and accounts</DialogDescription>
        <Rail section={section} active={active} onSelect={select} />
        <MobilePicker section={section} active={active} onSelect={select} />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <SetByOwner on={section === "model" || section === "agent"}>
            {section === "noveo" ? (
              <AccountSettings />
            ) : section === "billing" ? (
              <BillingSettings />
            ) : section === "github" ? (
              <div className="space-y-4">
                <Header id="github" title="GitHub" />
                <GithubAccount />
              </div>
            ) : section === "general" ? (
              <General />
            ) : section === "agent" ? (
              <AgentSettings tab={agentTab} onTab={setAgentTab} />
            ) : section === "linux" ? (
              <LinuxSettings />
            ) : section === "network" ? (
              <NetworkSettings />
            ) : section === "backend" ? (
              <BackendSettings />
            ) : section === "packages" ? (
              <PackagesSettings />
            ) : (
              <div className="space-y-5">
                {/* pr-8 keeps the toggle clear of the dialog's close button. */}
                <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
                  <h2 className="text-title font-medium tracking-tight">AI provider</h2>
                  {/* Sign in with an account, or paste a key: only that way's options show below. */}
                  <Segmented
                    size="sm"
                    aria-label="How to connect"
                    value={via}
                    onValueChange={setVia}
                    options={[
                      { value: "signin", label: <><LogIn className="size-3.5" /> Sign in</> },
                      { value: "key", label: <><KeyRound className="size-3.5" /> API key</> },
                    ]}
                  />
                </div>

                {via === "signin" && <QuickSignIn
                  active={active}
                  onChoose={(id) => { pick(id as PresetId); setAutoStart(id as PresetId); }}
                  onSignedIn={(id) => {
                    // Signed in: that provider becomes the source, and its models load.
                    const next = configFor(id as PresetId);
                    updateSettings(next);
                    saveProviderConfig(next);
                    pick(id as PresetId);
                  }}
                />}

                {via === "key" && (chosen
                  ? <ChosenProvider id={provider} active={active} onChange={() => setProvider(null)} />
                  : <ProviderGrid active={active} onChange={pick} />)}

                {chosen && (<>
                {provider === "chatgpt" ? (
                  <ChatgptAccount error={errorOf("account")} onChange={() => setTick((t) => t + 1)} />
                ) : oauth ? (
                  <OAuthAccount provider={oauth} error={errorOf("account")} autoStart={autoStart === provider} onStarted={() => setAutoStart(null)} onFlowEnd={(ok) => { if (!signInOnly) return; setSignInOnly(false); if (ok) use(); else onOpenChange(false); }} />
                ) : (
                  <>
                    {preset.group === "selfhosted" && (
                      <BaseUrl draft={draft} patch={patch} touch={touch} error={errorOf("baseUrl")} />
                    )}
                    {provider === "aperture" && <ApertureSetup baseUrl={draft.baseUrl} onFound={(baseUrl) => { patch({ baseUrl }); touch("baseUrl"); }} />}
                    {preset.keyHint !== null && (
                      <Field data-invalid={!!errorOf("apiKey")}>
                        <FieldLabel htmlFor="api-key">API key</FieldLabel>
                        <SecretInput
                          key={provider}
                          id="api-key"
                          value={draft.apiKey}
                          onBlur={() => touch("apiKey")}
                          aria-invalid={!!errorOf("apiKey")}
                          onChange={(e) => patch({ apiKey: e.target.value })}
                          placeholder={preset.keyHint}
                        />
                        {errorOf("apiKey") && <FieldError>{errorOf("apiKey")}</FieldError>}
                      </Field>
                    )}
                  </>
                )}

                {/* The model is picked in the composer's menu, from the provider's own list. Only a source with no
                    model set whose list couldn't load asks for one here. */}
                {provider !== "chatgpt" && !oauth && !draft.model.trim() && (loadError || errorOf("model")) && <ModelField
                  value={draft.model}
                  onChange={(model) => patch({ model })}
                  onBlur={() => touch("model")}
                  error={errorOf("model")}
                  models={models}
                  loading={loading}
                  loadError={loadError}
                  onRetry={() => { setLoadError(null); void load(); }}
                />}

                <Field orientation="horizontal" className="justify-between gap-4">
                  <FieldLabel htmlFor="provider-network">Connection</FieldLabel>
                  <Select
                    value={relayRequired(draft) || draft.network === "relay" ? "relay" : "direct"}
                    disabled={relayRequired(draft)}
                    onValueChange={(network) => patch({ network: network as "direct" | "relay" })}
                  >
                    <SelectTrigger id="provider-network" size="sm" className="w-[172px]"><SelectValue /></SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="direct">Automatic</SelectItem>
                      <SelectItem value="relay">Extension or Relay</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                {!signsIn && (
                  <div>
                    <button type="button"
                      onClick={() => setAdvanced((a) => !a)}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                      aria-expanded={advanced}
                    >
                      <ChevronDown className={cn("size-3.5 transition-transform", !advanced && "-rotate-90")} /> Advanced
                    </button>
                    {advanced && (
                      <div className="mt-3 space-y-5 border-l pl-4">
                        {preset.group !== "selfhosted" && <BaseUrl draft={draft} patch={patch} touch={touch} error={errorOf("baseUrl")} />}
                        <Headers draft={draft} patch={patch} />
                      </div>
                    )}
                  </div>
                )}

                {notes.length > 0 && <div className="space-y-2">{notes.map((p, i) => <Callout key={i} level={p.level} text={p.text} fix={p.fix} />)}</div>}
                {provider === "chatgpt" && <p className="text-xs text-muted-foreground">In the fx terminal, sign in with /login.</p>}
                </>)}
              </div>
            )}
            </SetByOwner>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t px-6 py-3">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>{isProvider ? "Cancel" : "Close"}</Button>
            {isProvider && (
              <Button onClick={use} disabled={!chosen || locked} aria-disabled={tried && blocking} className={cn(tried && blocking && "opacity-60")}>
                {!chosen ? "Use" : provider === active ? "Save" : `Use ${shortLabel(preset.label)}`}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** General: the theme, and the notifications below it. */
function General() {
  const { mode } = useTheme();
  return (
    <div className="space-y-4">
      <PageHeader title="General" />
      <Field>
        <FieldLabel>Theme</FieldLabel>
        <Segmented
          aria-label="Theme"
          value={mode}
          onValueChange={setThemeMode}
          options={(["system", "light", "dark"] as ThemeMode[]).map((m) => ({ value: m, label: m[0]!.toUpperCase() + m.slice(1) }))}
        />
      </Field>
      <div className="space-y-3 border-t pt-5">
        <SectionTitle>Notifications</SectionTitle>
        <NotificationSettings />
      </div>
    </div>
  );
}

function Header({ id, title, note, link, active }: { id: Section; title: string; note?: string; link?: { href: string; label: string }; active?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-surface text-foreground">
        <ProviderIcon id={id} className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h2 className="text-title font-medium tracking-tight">{title}</h2>
          {active && <Badge variant="outline" className="text-muted-foreground">Active</Badge>}
        </div>
        {(note || link) && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {note}
            {note && link && " "}
            {link && (
              <TextLink href={link.href} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5">
                {link.label}<ArrowUpRight className="size-3" />
              </TextLink>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
