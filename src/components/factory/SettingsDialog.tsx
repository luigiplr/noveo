import { useEffect, useRef, useState } from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { ArrowUpRight, Check, ChevronDown, CircleAlert, Eye, EyeOff, Info, KeyRound, Loader2, LogIn, Plus, RotateCw, TriangleAlert, X } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getState, updateSettings, useFactory } from "@/ui/factory";
import { setThemeMode, useTheme, type ThemeMode } from "@/ui/theme";
import { signedIn as chatgptSignedIn } from "@/ui/chatgpt";
import {
  configFor, GROUPS, isConfigured, latestModels, presetOf, PRESETS, problems, saveProviderConfig,
  type ModelSettings, type PresetId,
} from "@/ui/settings";
import { cn } from "@/ui/utils";
import { ChatgptAccount } from "./ChatgptAccount";
import { NotificationSettings } from "./NotificationSettings";
import { OAuthAccount } from "./OAuthAccount";
import { oauthOf, signInProviders, type OAuthProvider } from "@/ui/oauth";
import { listModels } from "@/ui/modelList";
import { GithubAccount } from "./GithubAccount";
import { ProviderIcon } from "./ProviderIcon";
import { ApertureSetup } from "./ApertureSetup";
import { NetworkSettings } from "./NetworkSettings";
import type { TileGlow } from "./tileGlow";
import { AgentSettings } from "./AgentSettings";
import { errorText } from "@/ui/staleBuild";
import { useSignIn } from "@/ui/useSignIn";
import { LinuxSettings } from "./LinuxSettings";
import { BackendSettings } from "./BackendSettings";
import { relayRequired } from "@/ui/modelNetwork";
import { onOwnersAi, useCollab } from "@/collab/session";
import { SetByOwner } from "./collab/SetByOwner";

// Aperture lists hundreds of models under its own spelling; these are the current Claude
// ones, under the id spelling Aperture answers with (so libfx sees the model it asked for).
export const APERTURE_CLAUDE: Array<[listed: string, id: string]> = [
  ["claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"],
  ["claude-opus-5-5", "anthropic/claude-opus-5.5"],
  ["claude-haiku-5-5", "anthropic/claude-haiku-5.5"],
  ["claude-fable-5-2", "anthropic/claude-fable-5.2"],
];

/** The rail's pages. Model holds every source (one dropdown, grouped); more accounts (deploy tokens) go in ACCOUNTS. */
type Section = "model" | "general" | "agent" | "linux" | "network" | "backend" | "github";
const ACCOUNTS: Array<{ id: "github"; label: string }> = [{ id: "github", label: "GitHub" }];
const shortLabel = (label: string) => label.replace("Tailscale ", "").replace("Vercel ", "");

/** Where Settings opens: "providers" (the API-key providers), "network", or "signin:<id>" (that sign-in started, its steps showing). */
export type SettingsPage = "providers" | "network" | "backend" | `signin:${string}`;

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
  const [showKey, setShowKey] = useState(false);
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
    setShowKey(false);
    setAdvanced(presetOf(id).group === "selfhosted");
    setDraft(id === getState().settings.preset ? getState().settings : configFor(id));
  }

  const select = (id: Section) => setSection(id);

  useEffect(() => {
    if (!open) return;
    // The form opens on the active source when it is an API-key or sign-in one; otherwise nothing is chosen.
    const s = getState().settings;
    if (page === "network" || page === "backend") { setProvider(null); setSection(page); return; }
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
      else setDraft((d) => (d.model.trim() ? d : { ...d, model: latestModels(ids).latest[0]?.id ?? ids[0] }));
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
            {section === "github" ? (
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
            ) : (
              <div className="space-y-5">
                {/* pr-8 keeps the toggle clear of the dialog's close button. */}
                <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
                  <h2 className="text-[15px] font-medium tracking-tight">AI provider</h2>
                  {/* Sign in with an account, or paste a key: only that way's options show below. */}
                  <div role="radiogroup" aria-label="How to connect" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
                    {([["signin", "Sign in", LogIn], ["key", "API key", KeyRound]] as const).map(([v, label, Icon]) => (
                      <button
                        key={v} type="button" role="radio" aria-checked={via === v} onClick={() => setVia(v)}
                        className={cn(
                          "flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium outline-none transition-[color,background-color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50",
                          via === v ? "bg-background text-foreground shadow-xs ring-1 ring-border dark:bg-accent" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className="size-3.5" strokeWidth={1.9} /> {label}
                      </button>
                    ))}
                  </div>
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
                  ? <ChosenProvider id={provider!} active={active} onChange={() => setProvider(null)} />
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
                      <Field label="API key" htmlFor="api-key" error={errorOf("apiKey")}>
                        <div className="relative">
                          <Input
                            id="api-key"
                            type={showKey ? "text" : "password"}
                            value={draft.apiKey}
                            onBlur={() => touch("apiKey")}
                            aria-invalid={!!errorOf("apiKey")}
                            onChange={(e) => patch({ apiKey: e.target.value })}
                            placeholder={preset.keyHint}
                            autoComplete="off"
                            spellCheck={false}
                            className="pr-9 font-mono text-[12.5px]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKey((s) => !s)}
                            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                            aria-label={showKey ? "Hide key" : "Show key"}
                          >
                            {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                          </button>
                        </div>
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

                <div className="flex items-center justify-between gap-4">
                  <Label htmlFor="provider-network" className="text-[13px]">Connection</Label>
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
                </div>

                {!signsIn && (
                  <div>
                    <button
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

/** The rail: Model, Appearance, then accounts. Radix Tabs (vertical) gives it ↑↓ and focus. */
function Rail({ section, active, onSelect }: { section: Section; active: PresetId | null; onSelect: (s: Section) => void }) {
  return (
    <aside className="hidden w-56 shrink-0 flex-col border-r bg-surface sm:flex">
      <div className="px-4 pt-5 pb-3 text-[13px] font-medium">Settings</div>
      <TabsPrimitive.Root orientation="vertical" value={section} onValueChange={(v) => onSelect(v as Section)} activationMode="automatic">
        <TabsPrimitive.List aria-label="Settings" className="flex flex-col px-2 pb-3">
          <RailTab value="model" icon={active && active !== "custom" ? active : "ai"} label="AI provider" detail={active ? shortLabel(presetOf(active).label) : undefined} dot={!!active} />
          <RailTab value="general" icon="appearance" label="General" />
          <RailTab value="agent" icon="agent" label="Agent" />
          <RailTab value="linux" icon="linux" label="Linux" />
          <RailTab value="network" icon="network" label="Network" />
          <RailTab value="backend" icon="backend" label="Backend" />
          <p className="mt-4 px-2 pb-1 text-[11px] font-medium text-muted-foreground">Account</p>
          {ACCOUNTS.map((a) => <RailTab key={a.id} value={a.id} icon={a.id} label={a.label} />)}
        </TabsPrimitive.List>
      </TabsPrimitive.Root>
    </aside>
  );
}

function RailTab({ value, icon, label, detail, dot }: { value: Section; icon: string; label: string; detail?: string; dot?: boolean }) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-muted-foreground outline-none transition-colors",
        "hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
        "data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs dark:data-[state=active]:bg-accent",
      )}
    >
      <ProviderIcon id={icon} className="size-3.5" />
      <span className="min-w-0 flex-1 truncate">
        {label}
        {detail && <span className="text-muted-foreground"> · {detail}</span>}
      </span>
      {dot && <span className="size-1.5 shrink-0 rounded-full bg-ok" aria-label="Active" />}
    </TabsPrimitive.Trigger>
  );
}

/** Under 640 px the rail is a select at the top. */
function MobilePicker({ section, active, onSelect }: { section: Section; active: PresetId | null; onSelect: (s: Section) => void }) {
  return (
    <div className="flex items-center gap-2.5 border-b py-3 pr-12 pl-4 sm:hidden">
      <select
        value={section}
        onChange={(e) => onSelect(e.target.value as Section)}
        className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-[14px]"
        aria-label="Settings section"
      >
        <option value="model">{active ? `AI provider · ${shortLabel(presetOf(active).label)}` : "AI provider"}</option>
        <option value="general">General</option>
        <option value="agent">Agent</option>
        <option value="linux">Linux</option>
        <option value="network">Network</option>
        <option value="backend">Backend</option>
        {ACCOUNTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
    </div>
  );
}

/** General: the theme, and the notifications below it. */
function General() {
  const { mode } = useTheme();
  return (
    <div className="space-y-4">
      <h2 className="text-[15px] font-medium tracking-tight">General</h2>
      <div className="space-y-1.5">
        <Label className="text-[13px]">Theme</Label>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {(["system", "light", "dark"] as ThemeMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setThemeMode(m)}
              className={cn(
                "h-8 rounded-md text-[13px] capitalize transition-colors",
                mode === m ? "bg-background text-foreground shadow-xs dark:bg-input/40" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-3 border-t pt-5">
        <h3 className="text-[13px] font-medium">Notifications</h3>
        <NotificationSettings />
      </div>
    </div>
  );
}

/** Account sign-ins above the dropdown, in registry order: the big labs first. */
function QuickSignIn({ active, onChoose, onSignedIn }: { active: PresetId | null; onChoose: (id: string) => void; onSignedIn: (id: string) => void }) {
  const providers = signInProviders();
  const [, setTick] = useState(0);
  // The shared sign-in start (src/ui/useSignIn.ts): it lets go if the pop-up is closed unfinished.
  const { busy, failure, start, cancel } = useSignIn((p) => onSignedIn(p.id));
  useEffect(() => {
    const offs = providers.map((p) => p.onChange(() => setTick((t) => t + 1)));
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!providers.length) return null;

  // start() runs inside the click itself, so the browser lets its pop-up open.
  function signIn(p: OAuthProvider) {
    if (p.status().signedIn) return onSignedIn(p.id);
    // Copy-code sign-ins need the form below; its button shows the consent warning.
    if (p.flow === "paste") return onChoose(p.id);
    start(p);
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {providers.map((p) => {
          const st = p.status();
          const on = active === p.id;
          // The second line: who is signed in, else what it bills (the provider's note).
          const line = busy === p.id ? "Signing in…" : st.signedIn ? st.account ?? "Signed in" : p.note.replace(/\s*Unofficial\.?$/, "");
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => signIn(p)}
              aria-busy={busy === p.id}
              aria-label={on ? `${p.label}: in use` : st.signedIn ? `Use ${p.label}` : `Sign in with ${p.label}`}
              title={line}
              className={cn(
                "group flex h-14 min-w-0 items-center gap-3 rounded-lg border px-3 text-left outline-none transition-[border-color,background-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50",
                on ? "border-agent/55 bg-agent/[0.06]" : "hover:border-foreground/25 hover:bg-accent/50",
              )}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-background">
                <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden><path d={p.logo.path} /></svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[13.5px] leading-tight font-medium">
                  <span className="truncate">{p.label}</span>
                  {p.warning && <span className="shrink-0 rounded bg-warn/15 px-1 py-px text-[10.5px] leading-none font-medium text-warn">Unofficial</span>}
                </span>
                <span className="mt-0.5 block truncate text-[12px] leading-tight text-muted-foreground">{line}</span>
              </span>
              {busy === p.id ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                : on ? <Check className="size-4 shrink-0 text-agent" />
                : st.signedIn ? <span className="size-1.5 shrink-0 rounded-full bg-ok" aria-label="Signed in" />
                : <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
            </button>
          );
        })}
      </div>
      {busy && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          Finish signing in in the window that opened.
          <button type="button" className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground" onClick={cancel}>Cancel</button>
        </p>
      )}
      {failure && <p className="text-xs text-destructive">{failure}</p>}
    </div>
  );
}

/** Every key and self-hosted source as tiles, grouped, like the sign-in tiles: one click opens its form. */
function ProviderGrid({ active, onChange }: { active: PresetId | null; onChange: (id: PresetId) => void }) {
  const groups = GROUPS.filter(([g]) => g !== "signin")
    .map(([g, title]) => [g, title, PRESETS.filter((p) => p.group === g && (p.available?.() ?? true))] as const)
    .filter(([, , list]) => list.length);
  const glow = useTileGlow();
  return (
    <div className="relative space-y-5" ref={glow.box} onPointerMove={glow.move} onPointerLeave={glow.leave} onFocus={glow.focus} onBlur={glow.leave}>
      <p className="text-[13px] leading-relaxed text-muted-foreground">Bring a key from any of these providers. It stays in this browser and is only sent to that provider.</p>
      {groups.map(([g, title, list]) => (
        <section key={g} className="space-y-2">
          <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g === "selfhosted" ? "Your own server" : title}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => {
              const on = p.id === active, saved = !on && isConfigured(p.id);
              const line = on ? "In use" : saved ? "Key saved" : p.note;
              return (
                <button
                  key={p.id} type="button" data-tile onClick={() => onChange(p.id)}
                  className={cn(
                    "group flex h-14 min-w-0 items-center gap-3 rounded-lg border px-3 text-left outline-none transition-[border-color,background-color] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    on ? "border-agent/55 bg-agent/[0.06]" : "hover:border-foreground/25 hover:bg-accent/50",
                  )}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-background"><ProviderIcon id={p.id} className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] leading-tight font-medium">{shortLabel(p.label)}</span>
                    {line && <span className="mt-0.5 block truncate text-[12px] leading-tight text-muted-foreground">{line}</span>}
                  </span>
                  {on ? <Check className="size-4 shrink-0 text-agent" />
                    : saved ? <span className="size-1.5 shrink-0 rounded-full bg-ok" aria-label="Key saved" />
                    : <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The tiles' hover (tileGlow.ts): made on the first pointer over the grid, none with reduced motion or no WebGL. */
function useTileGlow() {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<TileGlow | null | "loading">(null);
  const { resolved } = useTheme();
  useEffect(() => () => { if (scene.current && scene.current !== "loading") scene.current.dispose(); scene.current = null; }, [resolved]);
  const at = (el: EventTarget | null, x?: number, y?: number) => {
    const tile = (el as HTMLElement | null)?.closest?.("[data-tile]");
    const s = scene.current;
    if (s && s !== "loading") return s.hover(tile ? tile.getBoundingClientRect() : null, x, y);
    if (s === "loading" || !tile || !box.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    scene.current = "loading";
    const el2 = box.current;
    void import("./tileGlow").then(({ createTileGlow }) => {
      if (scene.current !== "loading") return;
      if (!el2.isConnected) { scene.current = null; return; }
      try {
        scene.current = createTileGlow(el2, { dark: resolved === "dark", color: getComputedStyle(document.documentElement).getPropertyValue("--agent").trim() });
        scene.current.hover(tile.getBoundingClientRect(), x, y);
      } catch (e) { console.warn("[tiles] no hover without WebGL", e); }
    });
  };
  return {
    box,
    move: (e: React.PointerEvent) => at(e.target, e.clientX, e.clientY),
    focus: (e: React.FocusEvent) => at(e.target),
    leave: () => { const s = scene.current; if (s && s !== "loading") s.hover(null); },
  };
}

/** The provider whose form shows below: what it is, where to get a key, and a way back to the list. */
function ChosenProvider({ id, active, onChange }: { id: PresetId; active: PresetId | null; onChange: () => void }) {
  const p = presetOf(id);
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-surface/50 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-md border bg-background"><ProviderIcon id={id} className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[14px] font-medium tracking-tight">{shortLabel(p.label)}</span>
          {id === active && <span className="rounded-full border border-agent/40 bg-agent/10 px-1.5 py-px text-[10.5px] text-agent">In use</span>}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {p.note || (p.group === "key" ? "Paste a key below." : "Point it at your server below.")}
          {p.keyUrl && (
            <> <a href={p.keyUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground">Get a key<ArrowUpRight className="size-3" /></a></>
          )}
        </p>
      </div>
      <Button variant="ghost" size="sm" className="h-8 shrink-0" onClick={onChange}>Change</Button>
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
          <h2 className="text-[15px] font-medium tracking-tight">{title}</h2>
          {active && <span className="rounded-full border px-1.5 py-px text-[10.5px] text-muted-foreground">Active</span>}
        </div>
        {(note || link) && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {note}
            {note && link && " "}
            {link && (
              <a href={link.href} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground">
                {link.label}<ArrowUpRight className="size-3" />
              </a>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function BaseUrl({ draft, patch, touch, error }: { draft: ModelSettings; patch: (p: Partial<ModelSettings>) => void; touch: (f: string) => void; error?: string }) {
  return (
    <Field label="Base URL" htmlFor="base-url" error={error}>
      <Input
        id="base-url"
        value={draft.baseUrl}
        onBlur={() => touch("baseUrl")}
        aria-invalid={!!error}
        onChange={(e) => patch({ baseUrl: e.target.value.trim() })}
        spellCheck={false}
        className="font-mono text-[12.5px]"
      />
    </Field>
  );
}

function Headers({ draft, patch }: { draft: ModelSettings; patch: (p: Partial<ModelSettings>) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <Label className="text-[13px]">Headers</Label>
        <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-xs" onClick={() => patch({ headers: [...draft.headers, { key: "", value: "" }] })}>
          <Plus className="size-3.5" /> Add
        </Button>
      </div>
      {draft.headers.length === 0 ? (
        <p className="text-xs text-muted-foreground">None.</p>
      ) : (
        <div className="space-y-1.5">
          {draft.headers.map((h, i) => (
            <div key={i} className="flex gap-1.5">
              <Input value={h.key} placeholder="Name" spellCheck={false} onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })} className="h-8 w-2/5 font-mono text-[12px]" />
              <Input value={h.value} placeholder="Value" spellCheck={false} onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} className="h-8 flex-1 font-mono text-[12px]" />
              <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Remove header" onClick={() => patch({ headers: draft.headers.filter((_, j) => j !== i) })}>
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The model: a combobox (Popover + cmdk) over the source's list, loaded on its own; any typed id can be used. */
function ModelField({ value, onChange, error, models, loading, loadError, onRetry }: {
  value: string; onChange: (v: string) => void; onBlur?: () => void; error?: string;
  models: string[] | null; loading: boolean; loadError: string | null; onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const typed = q.trim();
  return (
    <Field label="Model" htmlFor="model" error={error}>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setQ(""); }}>
        <PopoverTrigger asChild>
          <button
            id="model"
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-invalid={!!error}
            className="flex h-9 w-full items-center gap-2 rounded-md border bg-background px-3 text-left font-mono text-[12.5px] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 aria-invalid:border-destructive dark:bg-input/30"
          >
            <span className={cn("min-w-0 flex-1 truncate", !value && "text-muted-foreground")}>{value || "Choose a model"}</span>
            {loading ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : <ChevronDown className="size-3.5 text-muted-foreground" />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
          <Command>
            <CommandInput value={q} onValueChange={setQ} placeholder="Search or type a model id" className="font-mono text-[12.5px]" />
            <CommandList className="max-h-72">
              {typed && !(models ?? []).includes(typed) && (
                <CommandGroup>
                  <CommandItem value={`__use ${typed}`} onSelect={() => { onChange(typed); setOpen(false); }} className="font-mono text-[12px]">
                    Use {typed}
                  </CommandItem>
                </CommandGroup>
              )}
              {loading && !models && <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Loading models</div>}
              {models && (
                <CommandGroup>
                  {models.slice(0, 500).map((m) => (
                    <CommandItem key={m} value={m} onSelect={() => { onChange(m); setOpen(false); }} className="font-mono text-[12px]">
                      <span className="min-w-0 flex-1 truncate">{m}</span>
                      <Check className={cn("size-3.5", m === value ? "opacity-100" : "opacity-0")} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              <CommandEmpty>{models ? "No match." : "Type a model id."}</CommandEmpty>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {loadError && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">{loadError}</span>
          <button onClick={onRetry} className="inline-flex shrink-0 items-center gap-1 text-foreground hover:underline"><RotateCw className="size-3" /> Load models</button>
        </p>
      )}
    </Field>
  );
}

function Field({ label, htmlFor, hint, error, children }: { label: string; htmlFor: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-[13px]">{label}</Label>
      {children}
      {error ? (
        <p className="flex items-center gap-1.5 text-xs text-destructive"><CircleAlert className="size-3 shrink-0" />{error}</p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function Callout({ level, text, fix }: { level: "error" | "warn" | "info"; text: string; fix?: string }) {
  const Icon = level === "error" ? CircleAlert : level === "warn" ? TriangleAlert : Info;
  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-md border px-3 py-2 text-xs leading-relaxed",
        level === "error" && "border-destructive/30 bg-destructive/5 text-destructive",
        level === "warn" && "border-warn/40 bg-warn/10 text-foreground",
        level === "info" && "bg-surface text-muted-foreground",
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", level === "warn" && "text-warn")} />
      <div>
        <p className={cn(level === "info" && "text-foreground")}>{text}</p>
        {fix && <p className="mt-0.5 text-muted-foreground">{fix}</p>}
      </div>
    </div>
  );
}
