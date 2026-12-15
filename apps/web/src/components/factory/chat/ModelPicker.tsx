// The composer's model menu (also /model). Every source set up in this browser, without the list
// growing with each one: the models picked last on top, the sources in a column on the left, the
// chosen source's models on the right (a gateway's hundreds as top picks, then by lab), and one
// search across all of them. On a narrow screen the two columns become two steps.
import { useMemo, useState, useSyncExternalStore } from "react";
import Check from "lucide-react/icons/check";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Plus from "lucide-react/icons/plus";
import Users from "lucide-react/icons/users";
import { getState, updateSettings, useFactory } from "@/ui/factory";
import { configFor, isConfigured, latestModels, modelLabel, presetOf, PRESETS, saveProviderConfig, type ModelSettings } from "@/ui/settings";
import { useModelLists, useModelListsFailed } from "@/ui/modelList";
import { LAB_ORDER, labLabel, labOf, type Lab } from "@/ui/modelLabs";
import { pushRecentModel, useRecentModels } from "@/ui/recentModels";
import { formatUsd } from "@/ui/prices";
import { onOwnersAi, useCollab, chooseOwnerAi } from "@/collab/session";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { StatusDot } from "@/components/ui/status-dot";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { ModelsPicture } from "./ModelsPicture";
import { cn } from "@/ui/utils";
import { ProviderIcon } from "../ProviderIcon";
import { OwnersModel } from "../collab/ChatBits";
import { APERTURE_CLAUDE } from "@/ui/apertureModels";
import { setupOf } from "./Setup";
import { CliModels, cliModelLabel, useHarness } from "../harness/HarnessMenu";
import { isCli } from "@/harness/catalog";

const focusComposer = () => setTimeout(() => document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus(), 0);

/** A source with more models than this opens on top picks and a list by lab, not every model. */
const BIG = 40;

type Source = { s: ModelSettings; label: string; ids: string[]; loading: boolean; failed: boolean };

/** Every source set up in this browser (signed in, or a key saved), the one in use first. */
function readySources(current: ModelSettings): ModelSettings[] {
  const others = PRESETS.filter((p) => p.id !== current.preset && (p.available?.() ?? true) && isConfigured(p.id)).map((p) => configFor(p.id));
  return current.unset ? others : [current, ...others];
}

/** A source's models: its loaded list (with the model it is set to), else that model and its default. */
function modelsOf(s: ModelSettings, fetched: string[] | null): string[] {
  if (fetched?.length) return fetched.includes(s.model) || !s.model ? fetched : [s.model, ...fetched];
  // Aperture's Claude models until its own list comes in.
  const fallback = s.preset === "aperture" ? APERTURE_CLAUDE.map(([, id]) => id) : [presetOf(s.preset).model];
  return [...new Set([s.model, ...fallback].filter(Boolean))];
}

/** Newest first by the numbers in the name (gpt-6.3 before gpt-5), as a list's own order says nothing. */
const newestFirst = (ids: string[]) => [...ids].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

/** A long list's top picks: Claude's newest of each family, then the two newest of each other lab. */
function topPicks(ids: string[]): string[] {
  const out: string[] = [];
  for (const lab of LAB_ORDER) {
    if (lab === "other") continue;
    const mine = ids.filter((id) => labOf(id) === lab);
    if (!mine.length) continue;
    out.push(...(lab === "anthropic" ? latestModels(mine).latest.slice(0, 3).map((m) => m.id) : newestFirst(mine).slice(0, 2)));
  }
  return out;
}

/** Search across every source: label and id, each word in turn; names that start with the query first. */
function search(sources: Source[], q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: { source: Source; id: string; rank: number }[] = [];
  for (const source of sources) {
    for (const id of source.ids) {
      const hay = `${modelLabel(id)} ${id} ${source.label} ${labLabel(labOf(id))}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      hits.push({ source, id, rank: modelLabel(id).toLowerCase().startsWith(words[0] ?? "") ? 0 : 1 });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, 60);
}

// Below this width the menu shows one column at a time.
const NARROW = "(max-width: 639px)";
const subscribeNarrow = (l: () => void) => { const m = matchMedia(NARROW); m.addEventListener("change", l); return () => m.removeEventListener("change", l); };
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => matchMedia(NARROW).matches);

export function ModelMenu({ open, onOpenChange, onOpenSettings }: { open: boolean; onOpenChange: (open: boolean) => void; onOpenSettings: () => void }) {
  const settings = useFactory((s) => s.settings);
  const narrow = useNarrow();
  const [q, setQ] = useState("");
  // The source whose models show, the lab opened in a long list, and (narrow) which step is shown.
  const [view, setView] = useState<string | null>(null);
  const [lab, setLab] = useState<Lab | null>(null);
  const [step, setStep] = useState<"sources" | "models">("models");
  // With a CLI running the chat (the harness picker beside this), its models show here instead.
  const harness = useHarness();
  const recent = useRecentModels();
  // Read while the menu is open: sign-ins and saved keys change in Settings, which is closed by then.
  const configs = useMemo(() => (open ? readySources(settings) : []), [open, settings]);
  const lists = useModelLists(configs);
  const failed = useModelListsFailed(configs);
  const sources: Source[] = configs.map((s, i) => ({ s, label: presetOf(s.preset).label, ids: modelsOf(s, lists[i] ?? null), loading: !lists[i] && !failed[i], failed: !lists[i] && !!failed[i] }));
  const shown = sources.find((x) => x.s.preset === view) ?? sources[0];
  const typed = q.trim();

  const close = () => { onOpenChange(false); focusComposer(); };
  const openChange = (o: boolean) => {
    onOpenChange(o);
    if (o) { setQ(""); setView(settings.unset ? null : settings.preset); setLab(null); setStep(narrow ? "sources" : "models"); }
  };
  // A model from another source switches to that source, as Settings would.
  const choose = (s: ModelSettings, m: string) => {
    const cur = getState().settings;
    const next = s.preset === cur.preset && !cur.unset ? { ...cur, model: m } : { ...s, model: m, unset: false };
    updateSettings(next);
    if (next.preset !== cur.preset) saveProviderConfig(next);
    pushRecentModel(next.preset, m);
    close();
  };
  const show = (preset: string) => { setView(preset); setLab(null); setStep("models"); };
  const on = (preset: string, m: string) => !settings.unset && settings.preset === preset && settings.model === m;

  const setup = setupOf(settings);
  // A string from the store, so the selector's result stays the same between renders.
  const total = useFactory((s) => {
    const costs = s.chat.flatMap((c) => (c.kind === "meta" && c.cost ? [c.cost] : []));
    return costs.length ? formatUsd({ usd: costs.reduce((n, c) => n + c.usd, 0), approx: costs.some((c) => c.approx), detail: "" }) : "";
  });
  // In someone's session on their AI: their model, which only they can change.
  const ownersAi = useCollab(onOwnersAi);
  const sharedBy = useCollab((s) => (s.role === "guest" && s.ownerAi?.sharing ? s.owner?.name ?? null : null));
  if (ownersAi) return <OwnersModel hasOwn={!setup} />;

  // Recent: models picked last whose source is still set up, the one in use first when it isn't there.
  const recentRows = [
    ...(settings.unset || recent.some((r) => on(r.preset, r.model)) ? [] : [{ preset: settings.preset, model: settings.model }]),
    ...recent,
  ].filter((r) => sources.some((x) => x.s.preset === r.preset)).slice(0, 4);

  const modelRow = (source: Source, id: string, hint?: string, where?: string) => (
    <CommandItem key={`${source.s.preset} ${id}`} value={`${source.s.preset} ${id}`} title={id} onSelect={() => choose(source.s, id)} className="gap-2.5">
      <ProviderIcon id={labOf(id)} className="size-3.5 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{modelLabel(id)}</span>
      {(hint || where) && <span className="shrink-0 text-2xs text-muted-foreground">{hint ?? where}</span>}
      <Check className={cn("size-3.5 shrink-0", !on(source.s.preset, id) && "invisible")} />
    </CommandItem>
  );

  // The chosen source's models: a short list as it is, a long one as top picks and then by lab.
  const models = (source: Source) => {
    if (source.ids.length <= BIG) {
      const { latest, older } = latestModels(source.ids);
      return (
        <>
          <CommandGroup heading="Models">{latest.map((m) => modelRow(source, m.id, m.hint))}</CommandGroup>
          {older.length > 0 && <CommandGroup heading="Older">{older.map((id) => modelRow(source, id))}</CommandGroup>}
        </>
      );
    }
    if (lab) {
      return (
        <CommandGroup>
          <CommandItem value="__labs" onSelect={() => setLab(null)} className="gap-2 text-muted-foreground"><ChevronLeft className="size-3.5" /> {labLabel(lab)}</CommandItem>
          {newestFirst(source.ids.filter((id) => labOf(id) === lab)).map((id) => modelRow(source, id))}
        </CommandGroup>
      );
    }
    const labs = LAB_ORDER.map((l) => ({ l, n: source.ids.filter((id) => labOf(id) === l).length })).filter((x) => x.n);
    return (
      <>
        <CommandGroup heading="Top picks">{topPicks(source.ids).map((id) => modelRow(source, id, undefined, labLabel(labOf(id))))}</CommandGroup>
        <CommandGroup heading="By lab">
          {labs.map(({ l, n }) => (
            <CommandItem key={l} value={`__lab ${l}`} onSelect={() => setLab(l)} className="gap-2.5">
              <ProviderIcon id={l} className="size-3.5 text-muted-foreground" />
              <span className="flex-1">{labLabel(l)}</span>
              <span className="text-2xs text-muted-foreground tabular-nums">{n}</span>
              <ChevronRight className="size-3.5 text-muted-foreground" />
            </CommandItem>
          ))}
        </CommandGroup>
      </>
    );
  };

  const sourceRow = (source: Source) => {
    const p = source.s.preset;
    const inUse = !settings.unset && settings.preset === p;
    return (
      <CommandItem
        key={p} value={`__source ${p}`} onSelect={() => show(p)} onMouseEnter={narrow ? undefined : () => show(p)}
        className={cn("h-11 gap-2.5", !narrow && shown?.s.preset === p && "bg-accent")}
      >
        <ProviderIcon id={p} className="size-4" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-ui font-medium">{source.label}</span>
          <span className="truncate text-2xs text-muted-foreground">{inUse ? modelLabel(settings.model) : source.loading ? "Loading" : source.failed ? "Couldn’t load" : `${source.ids.length} models`}</span>
        </span>
        {inUse && <StatusDot tone="agent" label="In use" />}
        {narrow && <ChevronRight className="size-3.5 text-muted-foreground" />}
      </CommandItem>
    );
  };

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button type="button" title={total ? `This chat so far: ${total}` : undefined} className="flex h-7 min-w-0 items-center gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-accent data-[state=open]:text-foreground">
          {isCli(harness.current) ? (
            <span className="truncate">{cliModelLabel(harness.current, harness.model ?? "")}</span>
          ) : setup ? (
            <><StatusDot tone="warn" />Choose a model</>
          ) : (
            <><ProviderIcon id={settings.preset} className="size-3.5" /><span className="truncate">{modelLabel(settings.model)}</span></>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className={cn("p-0", isCli(harness.current) ? "w-[min(18rem,calc(100vw-1.5rem))]" : "w-[min(36rem,calc(100vw-1.5rem))]")} onCloseAutoFocus={(e) => { e.preventDefault(); focusComposer(); }}>
        {isCli(harness.current) ? (
          <CliModels id={harness.current} onPick={close} onOpenSettings={() => { onOpenChange(false); onOpenSettings(); }} />
        ) : sources.length === 0 ? (
          // Nothing set up yet: a picture of a source joining, and the one way on.
          <Empty className="gap-4 px-6 pt-2 pb-6">
            <ModelsPicture className="h-36 w-full" />
            <EmptyHeader>
              <EmptyTitle>No models yet</EmptyTitle>
              <EmptyDescription>Sign in with ChatGPT or Claude, or add an API key.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => { onOpenChange(false); onOpenSettings(); }}>
                <Plus className="size-3.5" /> Add a provider
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
        // Our own search across every source: cmdk's filter would only see the rows on screen.
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder="Search all models" className="text-ui" />
          {typed ? (
            <CommandList className="max-h-96">
              <CommandGroup heading="Matches">
                {search(sources, typed).map((h) => modelRow(h.source, h.id, undefined, h.source.label))}
                {!settings.unset && (
                  <CommandItem value={`__use ${typed}`} onSelect={() => choose(settings, typed)} className="font-mono text-xs">Use {typed}</CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          ) : (
            <CommandList className="max-h-none">
              {recentRows.length > 0 && (narrow ? step === "sources" : true) && (
                <div className="flex flex-wrap gap-1.5 border-b px-3 py-2.5" role="group" aria-label="Recent">
                  {recentRows.map((r) => {
                    const source = sources.find((x) => x.s.preset === r.preset)!;
                    return (
                      <Button
                        key={`${r.preset} ${r.model}`} variant="outline" size="xs" title={`${modelLabel(r.model)} · ${source.label}`} onClick={() => choose(source.s, r.model)}
                        className={cn("rounded-full", on(r.preset, r.model) && "border-agent/55")}
                      >
                        <ProviderIcon id={labOf(r.model)} className="size-3.5" />
                        {modelLabel(r.model)}
                      </Button>
                    );
                  })}
                </div>
              )}
              {narrow ? (
                <div className="max-h-80 overflow-y-auto p-1">
                  {step === "sources" || !shown ? (
                    <CommandGroup heading="Providers">{sources.map(sourceRow)}</CommandGroup>
                  ) : (
                    <>
                      <CommandGroup>
                        <CommandItem value="__sources" onSelect={() => setStep("sources")} className="gap-2 text-muted-foreground">
                          <ChevronLeft className="size-3.5" /> <ProviderIcon id={shown.s.preset} className="size-3.5" /> {shown.label}
                        </CommandItem>
                      </CommandGroup>
                      {models(shown)}
                    </>
                  )}
                </div>
              ) : (
                <div className="flex h-80">
                  <div className="w-48 shrink-0 overflow-y-auto border-r p-1">
                    <CommandGroup>{sources.map(sourceRow)}</CommandGroup>
                  </div>
                  <div className="min-w-0 flex-1 overflow-y-auto p-1">{shown && models(shown)}</div>
                </div>
              )}
            </CommandList>
          )}
          <CommandSeparator />
          <div className="p-1">
            {sharedBy && (
              <Button variant="ghost" size="sm" onClick={() => { chooseOwnerAi(true); close(); }} className="w-full justify-start text-muted-foreground">
                <Users className="size-3.5" /> Use {sharedBy}'s AI
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => { onOpenChange(false); onOpenSettings(); }} className="w-full justify-start text-muted-foreground">
              <Plus className="size-3.5" /> Add a provider
            </Button>
          </div>
        </Command>
        )}
      </PopoverContent>
    </Popover>
  );
}
