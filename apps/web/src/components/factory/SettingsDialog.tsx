import { useEffect, useState } from "react";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import ChevronDown from "lucide-react/icons/chevron-down";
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
import { configFor, forgetProviderConfig, fromPreset, isConfigured, latestModels, presetOf, PRESETS, problems, saveProviderConfig, type ModelSettings, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";
import { ChatgptAccount } from "./ChatgptAccount";
import { NotificationSettings } from "./NotificationSettings";
import { OAuthAccount } from "./OAuthAccount";
import { oauthOf } from "@/ui/oauth";
import { listModels } from "@/ui/modelList";
import { GithubAccount } from "./GithubAccount";
import { FigmaAccount } from "./FigmaAccount";
import { AccountSettings } from "./account/AccountSettings";
import { BillingSettings } from "./account/BillingSettings";
import { ACCOUNTS_LIVE, PRO_LIVE } from "@/account/session";
import { ProviderIcon } from "./ProviderIcon";
import { ApertureSetup } from "./ApertureSetup";
import { ComputerSettings, type ComputerTab } from "./ComputerSettings";
import { AgentSettings } from "./AgentSettings";
import { MemorySettings } from "./MemorySettings";
import { LinuxSettings } from "./LinuxSettings";
import { BackendSettings } from "./BackendSettings";
import { PluginsSettings } from "./plugins/PluginsSettings";
import { relayRequired } from "@/ui/modelNetwork";
import { onOwnersAi, useCollab } from "@/collab/session";
import { SetByOwner } from "./collab/SetByOwner";
import { MobilePicker, Rail, type Section } from "./SettingsNav";
import { BaseUrl, Callout, Headers, ModelField } from "./ModelSourceFields";
import { ProviderHeader, ProviderList } from "./ProviderList";
import { openAllProjects } from "./projectDialog";
import { UsageSetting } from "./UsageConsent";

/** Where Settings opens: "providers" (the API-key providers), "network", or "signin:<id>" (that sign-in started, its steps showing). */
export type SettingsPage = "providers" | "memory" | "network" | "workspace" | "phone" | "agents" | "backend" | "plugins" | "figma" | "account" | "billing" | `signin:${string}`;

/** page "providers": opens on Model with the API-key providers showing (the welcome's "Use an API key instead"). */
export function SettingsDialog({ open, onOpenChange, page }: { open: boolean; onOpenChange: (o: boolean) => void; page?: SettingsPage }) {
  // The source really in use; a fresh visitor has none.
  const active = useFactory((s) => (s.settings.unset ? null : s.settings.preset));
  const projectId = useFactory((s) => s.projectId);
  const [section, setSection] = useState<Section>("model");
  const [agentTab, setAgentTab] = useState("instructions");
  const [provider, setProvider] = useState<PresetId | null>(null);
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

  const [computerTab, setComputerTab] = useState<ComputerTab>("network");
  const select = (id: Section) => setSection(id);

  useEffect(() => {
    if (!open) return;
    // oxlint-disable-next-line react/set-state-in-effect -- opening sets the form from the settings store as it is now
    if (page === "network" || page === "workspace" || page === "phone" || page === "agents") { setProvider(null); setComputerTab(page); setSection("computer"); return; }
    if (page === "memory" || page === "backend" || page === "plugins" || page === "figma") { setProvider(null); setSection(page); return; }
    if (page === "account" && ACCOUNTS_LIVE) { setProvider(null); setSection("noveo"); return; }
    if (page === "billing" && PRO_LIVE) { setProvider(null); setSection("billing"); return; }
    setSignInOnly(!!page?.startsWith("signin:"));
    if (page?.startsWith("signin:")) { const id = page.slice(7) as PresetId; pick(id); setAutoStart(id); return; }
    // The page opens on the list: what's connected, and what's left to add.
    setAutoStart(null);
    setProvider(null); setSection("model"); setModels(null); setLoadError(null); setTouched(new Set()); setTried(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isProvider = section === "model";
  // In someone's session on their AI, only they change it.
  const locked = useCollab(onOwnersAi);
  const preset = presetOf(provider ?? "custom");
  const chosen = isProvider && provider !== null;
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
      const ids = await listModels(draft);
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

  /** New chats use this source (the list's radio, the form's button). */
  function chooseForNewChats(id: PresetId) {
    const next = { ...(id === provider ? draft : configFor(id)), unset: false };
    updateSettings(next);
    saveProviderConfig(next);
  }

  /** Saves the form's source; it's used for new chats when nothing else is, or `use` says so. */
  function save(use = false) {
    if (!chosen) return false;
    if (blocking) { setTried(true); return false; }
    const next = { ...draft, unset: false, headers: draft.headers.filter((h) => h.key.trim()) };
    saveProviderConfig(next);
    if (use || active === null || active === provider) updateSettings(next);
    return true;
  }

  /** From the welcome's sign-in: that source in use, and Settings closed. */
  function use() {
    if (save(true)) onOpenChange(false);
  }

  /** Done: a sign-in saves itself; a key or a server is saved here. Then back to the list. */
  function done() {
    if (!provider) return;
    if (signsIn) {
      if (active === null && isConfigured(provider)) chooseForNewChats(provider);
      setProvider(null);
    } else if (save()) setProvider(null);
  }

  /** Drops a key or server. When it was in use, new chats move to another connected source, if any. */
  function remove() {
    if (!provider) return;
    forgetProviderConfig(provider);
    if (active === provider) {
      const other = PRESETS.find((p) => p.id !== provider && (p.available?.() ?? true) && isConfigured(p.id));
      if (other) chooseForNewChats(other.id);
      else { updateSettings({ ...fromPreset(provider), unset: true }); forgetProviderConfig(provider); }
    }
    setProvider(null);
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
            ) : section === "figma" ? (
              <div className="space-y-4">
                <Header id="figma" title="Figma" note="Lets the agent read the Figma frames you share in the chat." />
                <FigmaAccount />
              </div>
            ) : section === "general" ? (
              <General />
            ) : section === "agent" ? (
              <AgentSettings tab={agentTab} onTab={setAgentTab} onProjectSettings={() => { onOpenChange(false); openAllProjects(projectId ?? undefined, "instructions"); }} />
            ) : section === "memory" ? (
              <MemorySettings />
            ) : section === "linux" ? (
              <LinuxSettings />
            ) : section === "computer" ? (
              <ComputerSettings tab={computerTab} onTab={setComputerTab} />
            ) : section === "backend" ? (
              <BackendSettings />
            ) : section === "plugins" ? (
              <PluginsSettings />
            ) : (
              <div className="space-y-5">
                {!chosen && <ProviderList
                  active={active}
                  onUse={(id) => chooseForNewChats(id)}
                  onOpen={(id, auto) => { pick(id); setAutoStart(auto ? id : null); }}
                />}

                {chosen && provider && <ProviderHeader
                  id={provider}
                  active={active}
                  onBack={() => setProvider(null)}
                  onSwitch={(id) => { pick(id); setAutoStart(null); }}
                  onUse={() => (signsIn ? chooseForNewChats(provider) : save(true))}
                />}

                {chosen && (<>
                {provider === "chatgpt" ? (
                  <ChatgptAccount error={errorOf("account")} onChange={() => setTick((t) => t + 1)} />
                ) : oauth ? (
                  <OAuthAccount provider={oauth} error={errorOf("account")} autoStart={autoStart === provider} onStarted={() => setAutoStart(null)} onFlowEnd={(ok) => {
                    if (signInOnly) { setSignInOnly(false); if (ok) use(); else onOpenChange(false); return; }
                    // The first source connected is the one new chats use.
                    if (ok && active === null) chooseForNewChats(oauth.id);
                  }} />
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

          <div className="flex shrink-0 items-center gap-2 border-t px-6 py-3">
            {/* A key or a server that's saved can be removed; a sign-in signs out in its own card. */}
            {chosen && provider && !signsIn && isConfigured(provider) && (
              <Button variant="ghost" className="-ml-3 text-destructive hover:text-destructive" disabled={locked} onClick={remove}>
                {preset.group === "key" ? "Remove key" : "Remove"}
              </Button>
            )}
            <span className="flex-1" />
            {chosen ? (
              <Button onClick={done} disabled={locked} aria-disabled={tried && blocking} className={cn(tried && blocking && "opacity-60")}>
                {signsIn || (provider && isConfigured(provider)) ? "Done" : "Connect"}
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Close</Button>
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
      <div className="space-y-3 border-t pt-5">
        <SectionTitle>Privacy</SectionTitle>
        <UsageSetting />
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
