// Plugins' model providers (contributes.providers): each joins Settings → AI providers as a
// source of its own, beside the built-in ones (src/ui/settings.ts addPreset), with the plugin's
// base URL and models. The person adds their key there; Noveo's own client calls the provider,
// so a provider runs no plugin code and needs no permission. Its id is plugin:<plugin>-<id>.
// A provider whose plugin goes away leaves Settings, and a saved choice of it falls back as an
// unknown source does.
import type { Manifest } from "./manifest";
import { slugOf } from "./partFiles";

type Provider = Manifest["contributes"]["providers"][number];

/** The header each provider sends its key in, when it isn't Authorization: Bearer (src/ui/factory/modelRoute.ts). */
const keyHeaders = new Map<string, string>();
export const pluginKeyHeader = (preset: string) => keyHeaders.get(preset) ?? null;

const providerId = (pkgName: string, id: string) => `plugin:${slugOf(pkgName)}-${id}` as const;

/** Adds the provider to the sources; returns its remover. */
export async function registerProvider(pkgName: string, pluginLabel: string, p: Provider): Promise<() => void> {
  const { addPreset } = await import("@/ui/settings");
  const id = providerId(pkgName, p.id);
  const off = addPreset({
    id,
    label: p.label,
    mark: p.label.replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || "··",
    group: p.auth.type === "none" ? "selfhosted" : "key",
    baseUrl: () => p.baseUrl,
    model: p.models[0]!.id,
    keyHint: p.auth.type === "none" ? null : `${p.label} API key`,
    ...(p.keyUrl ? { keyUrl: p.keyUrl } : {}),
    note: `From the ${pluginLabel} plugin.`,
  });
  if (p.auth.type === "header") keyHeaders.set(id, p.auth.header);
  return () => { off(); keyHeaders.delete(id); };
}
