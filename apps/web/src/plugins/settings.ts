// A plugin's settings: the fields its manifest declares (contributes.settings), the values the
// person set in Settings → Plugins, kept in this browser per plugin, and what the plugin reads
// back (settings_get on noveo-host): the person's values over the defaults. A secret field's value
// stays here like every other key a person types; only the plugin it belongs to reads it.
import type { Manifest } from "./manifest";

export type SettingField = Manifest["contributes"]["settings"][string];
export type SettingValues = Record<string, string | number | boolean>;

const keyOf = (id: string) => `plugin.settings.${id}`;
const listeners = new Set<() => void>();
export const onSettingsChange = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** The values the person set, only for fields the manifest still declares, each of the field's type. */
function cleanValues(fields: Manifest["contributes"]["settings"], saved: Record<string, unknown> | undefined): SettingValues {
  const out: SettingValues = {};
  for (const [k, f] of Object.entries(fields)) {
    const v = saved?.[k];
    if (f.type === "string" && typeof v === "string" && (!f.enum || f.enum.includes(v))) out[k] = v;
    if (f.type === "number" && typeof v === "number" && Number.isFinite(v) && (f.minimum === undefined || v >= f.minimum) && (f.maximum === undefined || v <= f.maximum)) out[k] = v;
    if (f.type === "boolean" && typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** The manifest's defaults, with the person's values over them. */
export function effectiveSettings(fields: Manifest["contributes"]["settings"], saved: Record<string, unknown> | undefined): SettingValues {
  const out: SettingValues = {};
  for (const [k, f] of Object.entries(fields)) if (f.default !== undefined) out[k] = f.default;
  return { ...out, ...cleanValues(fields, saved) };
}

export async function savedSettings(id: string): Promise<Record<string, unknown>> {
  const { kv } = await import("@/ui/kv");
  return (await kv.get<Record<string, unknown>>(keyOf(id))) ?? {};
}

export async function saveSetting(id: string, key: string, value: string | number | boolean | null) {
  const { kv } = await import("@/ui/kv");
  const all = { ...(await savedSettings(id)) };
  if (value === null) delete all[key]; else all[key] = value;
  await kv.set(keyOf(id), all);
  for (const l of listeners) l();
}

/** Forgets a removed plugin's settings. */
export async function forgetSettings(id: string) {
  const { kv } = await import("@/ui/kv");
  await kv.del(keyOf(id)).catch(() => {});
}
