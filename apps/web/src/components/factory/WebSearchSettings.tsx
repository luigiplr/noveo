// Settings → Agent → Web search: what the agent's web_search uses (src/mcp/webSearch.ts). Built in
// needs no key; an Exa or Tavily key is optional. Saved in this browser only.
import { useState } from "react";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { SecretInput } from "@/components/ui/secret-input";
import { Segmented } from "@/components/ui/segmented";
import { ExternalLink } from "@/components/ui/text-link";
import { loadSearchSettings, saveSearchSettings, SEARCH_PROVIDERS, type SearchSettings } from "@/mcp/webSearch";

/** embedded: inside the Agent page's tabs, which name it, so only the one-line note shows. */
export function WebSearchSettings({ embedded = false }: { embedded?: boolean }) {
  const [s, setS] = useState<SearchSettings>(loadSearchSettings);
  const update = (patch: Partial<SearchSettings>) => setS((cur) => { const next = { ...cur, ...patch }; saveSearchSettings(next); return next; });
  const p = SEARCH_PROVIDERS.find((x) => x.id === s.provider)!;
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
      {p.keyUrl && (
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="search-key">{p.label} API key</FieldLabel>
            <ExternalLink href={p.keyUrl}>Get a key</ExternalLink>
          </div>
          <SecretInput id="search-key" value={s.apiKey} onChange={(e) => update({ apiKey: e.target.value })} />
          <FieldDescription>Stays in this browser.{!s.apiKey.trim() && " Until you add one, Built in is used."}</FieldDescription>
        </Field>
      )}
    </FieldGroup>
  );
}
