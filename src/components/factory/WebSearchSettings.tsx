// Settings → Agent → Web search: what the agent's web_search uses (src/mcp/webSearch.ts). Built in
// needs no key; an Exa or Tavily key is optional. Saved in this browser only.
import { useState } from "react";
import { ArrowUpRight, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loadSearchSettings, saveSearchSettings, SEARCH_PROVIDERS, type SearchSettings } from "@/mcp/webSearch";
import { cn } from "@/ui/utils";

/** embedded: inside the Agent page's tabs, which name it, so only the one-line note shows. */
export function WebSearchSettings({ embedded = false }: { embedded?: boolean }) {
  const [s, setS] = useState<SearchSettings>(loadSearchSettings);
  const [show, setShow] = useState(false);
  const update = (patch: Partial<SearchSettings>) => setS((cur) => { const next = { ...cur, ...patch }; saveSearchSettings(next); return next; });
  const p = SEARCH_PROVIDERS.find((x) => x.id === s.provider)!;
  return (
    <div className="space-y-5">
      {embedded ? <p className="text-xs text-muted-foreground">How the agent searches the web. Works without a key.</p> : (
        <div className="space-y-1">
          <h2 className="text-[15px] font-medium tracking-tight">Web search</h2>
          <p className="text-xs text-muted-foreground">How the agent searches the web. Works without a key.</p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label className="text-[13px]">Search with</Label>
        <div className="grid gap-1 rounded-lg bg-muted p-1 sm:grid-cols-3">
          {SEARCH_PROVIDERS.map((x) => (
            <button
              key={x.id}
              onClick={() => update({ provider: x.id, apiKey: x.id === s.provider ? s.apiKey : "" })}
              className={cn(
                "h-8 rounded-md px-2 text-[13px] transition-colors",
                s.provider === x.id ? "bg-background text-foreground shadow-xs dark:bg-input/40" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{p.note}</p>
      </div>
      {p.keyUrl && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="search-key" className="text-[13px]">{p.label} API key</Label>
            <a href={p.keyUrl} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
              Get a key <ArrowUpRight className="size-3" />
            </a>
          </div>
          <div className="relative">
            <Input id="search-key" type={show ? "text" : "password"} value={s.apiKey} onChange={(e) => update({ apiKey: e.target.value })} autoComplete="off" spellCheck={false} className="pr-9 font-mono text-[13px]" />
            <button onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? "Hide key" : "Show key"}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">Stays in this browser.{!s.apiKey.trim() && " Until you add one, Built in is used."}</p>
        </div>
      )}
    </div>
  );
}
