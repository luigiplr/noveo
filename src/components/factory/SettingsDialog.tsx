import { useEffect, useMemo, useState } from "react";
import { CircleAlert, Eye, EyeOff, Info, Loader2, Plus, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getState, updateSettings } from "@/ui/factory";
import { fetchModels, fromPreset, isCrossOrigin, presetOf, PRESETS, problems, relayIsUp, viaTunnel, type ModelSettings, type PresetId } from "@/ui/settings";
import { cn } from "@/ui/utils";

// Aperture lists hundreds of models under its own spelling; these are the current Claude
// ones, under the id spelling Aperture answers with (so libfx sees the model it asked for).
const APERTURE_CLAUDE: Array<[listed: string, id: string]> = [
  ["claude-sonnet-5-5", "anthropic/claude-sonnet-5.5"],
  ["claude-opus-5-5", "anthropic/claude-opus-5.5"],
  ["claude-haiku-5-5", "anthropic/claude-haiku-5.5"],
  ["claude-fable-5-2", "anthropic/claude-fable-5.2"],
];

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [draft, setDraft] = useState<ModelSettings>(() => getState().settings);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(getState().settings);
    setModels(null);
    setLoadError(null);
    setTouched(new Set());
    setTried(false);
  }, [open]);

  const preset = presetOf(draft.preset);
  const issues = problems(draft);
  const blocking = issues.some((p) => p.level === "error");
  // A field's error shows once the user has left it, or tried to save; never on an untouched form.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [tried, setTried] = useState(false);
  const touch = (f: string) => setTouched((t) => (t.has(f) ? t : new Set(t).add(f)));
  const errorOf = (f: "baseUrl" | "apiKey" | "model") =>
    tried || touched.has(f) ? issues.find((p) => p.field === f && p.level === "error")?.text : undefined;
  const notes = issues.filter((p) => !p.field);
  const patch = (p: Partial<ModelSettings>) => {
    setDraft((d) => ({ ...d, ...p }));
    if ("baseUrl" in p || "apiKey" in p) { setModels(null); setLoadError(null); }
  };

  function choose(id: PresetId) {
    setDraft((d) => (id === d.preset ? d : fromPreset(id, { headers: d.headers })));
    setTouched(new Set());
    setTried(false);
    setModels(null);
    setLoadError(null);
  }

  async function load() {
    setLoading(true);
    setLoadError(null);
    try {
      let ids = await fetchModels(draft);
      if (draft.preset === "aperture") {
        const curated = APERTURE_CLAUDE.filter(([l]) => ids.includes(l)).map(([, id]) => id);
        ids = [...curated, ...ids.filter((x) => !APERTURE_CLAUDE.some(([l]) => l === x))];
      }
      setModels(ids);
      if (!ids.length) setLoadError("The server lists no models.");
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    if (!models) return [];
    const q = draft.model.trim().toLowerCase();
    const hit = models.filter((m) => !q || m.toLowerCase().includes(q) || models.includes(draft.model));
    return hit.slice(0, 200);
  }, [models, draft.model]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-[560px]">
        <DialogHeader className="px-6 pt-5 pb-4">
          <DialogTitle className="text-[15px]">Model source</DialogTitle>
          <DialogDescription className="text-[13px]">
            Any OpenAI-compatible API. Saved in this browser.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-5 overflow-y-auto px-6 pb-5">
          <div className="grid grid-cols-5 gap-1 rounded-lg bg-muted p-1">
            {PRESETS.map((p) => {
              const available = p.available?.() ?? true;
              const btn = (
                <button
                  key={p.id}
                  disabled={!available}
                  onClick={() => choose(p.id)}
                  className={cn(
                    "rounded-md px-1.5 py-1.5 text-[12px] leading-tight font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                    draft.preset === p.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label.replace("Tailscale ", "").replace("Vercel ", "")}
                </button>
              );
              return available ? btn : (
                <Tooltip key={p.id}>
                  <TooltipTrigger asChild><span className="grid">{btn}</span></TooltipTrigger>
                  <TooltipContent>Start the dev server with APERTURE_URL to use Aperture.</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
          <p className="-mt-3 text-xs text-muted-foreground">{preset.label}: {preset.note}</p>

          <Field label="Base URL" htmlFor="base-url" hint="Requests go to {base URL}/chat/completions." error={errorOf("baseUrl")}>
            <Input
              id="base-url"
              value={draft.baseUrl}
              onBlur={() => touch("baseUrl")}
              aria-invalid={!!errorOf("baseUrl")}
              onChange={(e) => patch({ baseUrl: e.target.value.trim(), preset: draft.preset === "gateway" || draft.preset === "aperture" ? "custom" : draft.preset })}
              spellCheck={false}
              className="font-mono text-[12.5px]"
            />
          </Field>

          {isCrossOrigin(draft) && (
            <div className="space-y-1.5">
              <Label className="text-[13px]">Connection</Label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                {([["tunnel", "Through the tunnel", "No CORS"], ["direct", "Connect directly", "The server must allow CORS"]] as const).map(([v, label, sub]) => {
                  const on = (viaTunnel(draft) ? "tunnel" : "direct") === v;
                  const off = v === "tunnel" && !relayIsUp();
                  return (
                    <button
                      key={v}
                      disabled={off}
                      onClick={() => patch({ network: v })}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                        on ? "bg-background shadow-xs" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="block text-[12.5px] font-medium">{label}</span>
                      <span className="block text-[11px] text-muted-foreground">{off ? "The relay isn't answering" : sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <Field label="API key" htmlFor="api-key" error={errorOf("apiKey")} hint={preset.keyHint === null ? "Not needed: Aperture knows you by your tailnet identity." : "Sent only to this base URL, as a bearer token."}>
            <div className="relative">
              <Input
                id="api-key"
                type={showKey ? "text" : "password"}
                onBlur={() => touch("apiKey")}
                aria-invalid={!!errorOf("apiKey")}
                value={draft.apiKey}
                disabled={preset.keyHint === null}
                onChange={(e) => patch({ apiKey: e.target.value })}
                placeholder={preset.keyHint ?? "none"}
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

          <div className="space-y-2">
            <div className="flex items-center">
              <Label className="text-[13px]">Custom headers</Label>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto h-7 gap-1 px-2 text-xs"
                onClick={() => patch({ headers: [...draft.headers, { key: "", value: "" }] })}
              >
                <Plus className="size-3.5" /> Add header
              </Button>
            </div>
            {draft.headers.length === 0 ? (
              <p className="text-xs text-muted-foreground">None. Added to every model request, e.g. an organization id.</p>
            ) : (
              <div className="space-y-1.5">
                {draft.headers.map((h, i) => (
                  <div key={i} className="flex gap-1.5">
                    <Input
                      value={h.key}
                      placeholder="Header"
                      spellCheck={false}
                      onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })}
                      className="h-8 w-2/5 font-mono text-[12px]"
                    />
                    <Input
                      value={h.value}
                      placeholder="Value"
                      spellCheck={false}
                      onChange={(e) => patch({ headers: draft.headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
                      className="h-8 flex-1 font-mono text-[12px]"
                    />
                    <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Remove header" onClick={() => patch({ headers: draft.headers.filter((_, j) => j !== i) })}>
                      <X className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Field label="Model" htmlFor="model" error={errorOf("model")}>
            <div className="flex gap-1.5">
              <Input
                id="model"
                value={draft.model}
                onBlur={() => touch("model")}
                aria-invalid={!!errorOf("model")}
                onChange={(e) => patch({ model: e.target.value })}
                placeholder="provider/model-id"
                spellCheck={false}
                className="flex-1 font-mono text-[12.5px]"
              />
              <Button variant="outline" className="shrink-0 text-[13px]" onClick={load} disabled={loading}>
                {loading && <Loader2 className="size-3.5 animate-spin" />} Load models
              </Button>
            </div>
            {loadError && <Callout level="error" text={loadError} />}
            {models && models.length > 0 && (
              <div className="mt-1.5 max-h-44 overflow-y-auto rounded-md border p-1">
                {filtered.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No listed model matches.</p>}
                {filtered.map((m) => (
                  <button
                    key={m}
                    onClick={() => patch({ model: m })}
                    className={cn(
                      "block w-full truncate rounded px-2 py-1 text-left font-mono text-[12px] hover:bg-accent",
                      m === draft.model ? "bg-accent text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {m}
                  </button>
                ))}
                {models.length > filtered.length && filtered.length === 200 && (
                  <p className="px-2 py-1 text-[11px] text-muted-foreground">Showing 200 of {models.length}; type to filter.</p>
                )}
              </div>
            )}
          </Field>

          {notes.length > 0 && (
            <div className="space-y-2">
              {notes.map((p, i) => <Callout key={i} level={p.level} text={p.text} fix={p.fix} />)}
            </div>
          )}

          {draft.preset !== "gateway" && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              The fx terminal and Chat both use this source.
            </p>
          )}
        </div>

        <DialogFooter className="border-t px-6 py-3.5">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            aria-disabled={tried && blocking}
            className={cn(tried && blocking && "opacity-60")}
            onClick={() => {
              if (blocking) { setTried(true); return; }
              updateSettings({ ...draft, headers: draft.headers.filter((h) => h.key.trim()) });
              onOpenChange(false);
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
        "mt-1.5 flex gap-2.5 rounded-md border px-3 py-2 text-xs leading-relaxed",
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
