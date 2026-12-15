// A plugin's settings form (contributes.settings), on its row in Settings → Plugins: one field
// per setting, saved in this browser as it changes (src/plugins/settings.ts). The plugin reads
// the values with settings_get.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SecretInput } from "@/components/ui/secret-input";
import { Switch } from "@/components/ui/switch";
import type { InstalledPlugin } from "@/plugins/store";
import { onSettingsChange, saveSetting, savedSettings, type SettingField } from "@/plugins/settings";

function useSaved(id: string) {
  const [saved, setSaved] = useState<Record<string, unknown> | null>(null);
  const rev = useSyncExternalStore(onSettingsChange, () => version, () => 0);
  useEffect(() => { void savedSettings(id).then(setSaved); }, [id, rev]);
  return saved;
}
let version = 0;
onSettingsChange(() => { version++; });

export function PluginSettingsForm({ e }: { e: InstalledPlugin }) {
  const fields = Object.entries(e.manifest.contributes.settings);
  const saved = useSaved(e.id);
  if (!fields.length || !saved) return null;
  return (
    <div className="space-y-3">
      <p className="text-2xs font-medium text-muted-foreground">Settings</p>
      {fields.map(([key, f]) => <SettingRow key={key} id={e.id} k={key} f={f} value={saved[key]} />)}
    </div>
  );
}

function SettingRow({ id, k, f, value }: { id: string; k: string; f: SettingField; value: unknown }) {
  const fid = `plugin-${id}-${k}`.replace(/[^\w-]/g, "-");
  const save = (v: string | number | boolean | null) => void saveSetting(id, k, v);
  if (f.type === "boolean") {
    const on = typeof value === "boolean" ? value : f.default ?? false;
    return (
      <Field orientation="horizontal" className="items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <FieldLabel htmlFor={fid}>{f.title}</FieldLabel>
          {f.description && <FieldDescription>{f.description}</FieldDescription>}
        </div>
        <Switch id={fid} checked={on} onCheckedChange={(v) => save(v)} />
      </Field>
    );
  }
  return (
    <Field>
      <FieldLabel htmlFor={fid}>{f.title}</FieldLabel>
      {f.type === "string" && f.enum ? (
        <NativeSelect id={fid} value={typeof value === "string" ? value : f.default ?? ""} onChange={(ev) => save(ev.target.value)}>
          {!f.default && <NativeSelectOption value="">Pick one</NativeSelectOption>}
          {f.enum.map((o) => <NativeSelectOption key={o} value={o}>{o}</NativeSelectOption>)}
        </NativeSelect>
      ) : (
        // Keyed by the saved value, so a change saved elsewhere starts the field over.
        <TextSetting key={String(value ?? "")} id={fid} f={f} value={value} onSave={save} />
      )}
      {f.description && <FieldDescription>{f.description}</FieldDescription>}
    </Field>
  );
}

/** A text or number field that saves when it loses focus. */
function TextSetting({ id, f, value, onSave }: { id: string; f: Extract<SettingField, { type: "string" | "number" }>; value: unknown; onSave: (v: string | number | null) => void }) {
  const initial = typeof value === "string" || typeof value === "number" ? String(value) : "";
  const [text, setText] = useState(initial);
  const placeholder = f.default !== undefined ? String(f.default) : undefined;
  const commit = () => {
    if (text === initial) return;
    if (!text.trim()) return onSave(null);
    if (f.type === "number") {
      const n = Number(text);
      if (Number.isFinite(n) && (f.minimum === undefined || n >= f.minimum) && (f.maximum === undefined || n <= f.maximum)) onSave(n);
      else setText(initial);
      return;
    }
    onSave(text);
  };
  const props = { id, value: text, placeholder, onChange: (ev: React.ChangeEvent<HTMLInputElement>) => setText(ev.target.value), onBlur: commit, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter") commit(); } };
  if (f.type === "string" && f.secret) return <SecretInput {...props} />;
  return <Input {...props} {...(f.type === "number" ? { inputMode: "decimal" as const, min: f.minimum, max: f.maximum } : {})} />;
}
