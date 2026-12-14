// An extension asks for a key: a card above the composer, like the agent's questions. The value
// is saved as one of the project's secrets in this browser and handed to that extension only;
// it never enters the conversation (src/ext/secretRequests.ts).
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { SecretInput } from "@/components/ui/secret-input";
import { Spinner } from "@/components/ui/spinner";
import { declineSecretRequest, saveSecretRequest, useSecretRequest, wireSecretPrompt } from "@/ext/secretRequests";
import { PackageMark } from "./common";

export function SecretRequestCard() {
  useEffect(() => wireSecretPrompt(), []);
  const req = useSecretRequest();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Another request starts with an empty form.
  const [formFor, setFormFor] = useState(req?.id);
  if (formFor !== req?.id) { setFormFor(req?.id); setValues({}); setError(null); setBusy(false); }
  if (!req) return null;
  const ready = req.fields.some((f) => values[f.key]?.trim());

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveSecretRequest(req.id, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="mb-2 rounded-2xl border bg-surface px-4 py-3.5 animate-in fade-in slide-in-from-bottom-1 duration-200"
      role="region"
      aria-label={`${req.ext} asks for a key`}
      onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save(); }}
    >
      <div className="flex items-start gap-3">
        <PackageMark name={req.ext} className="mt-0.5 size-8" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-0.5">
            <p className="text-ui font-medium">{req.ext} needs {req.fields.length === 1 ? `your ${req.fields[0]!.title}` : "a few keys"}</p>
            {req.message && <p className="text-xs text-muted-foreground">{req.message}</p>}
          </div>
          {req.fields.map((f, i) => (
            <Field key={f.key}>
              {req.fields.length > 1 && <FieldLabel htmlFor={`ext-secret-${req.id}-${f.key}`}>{f.title}</FieldLabel>}
              <SecretInput
                id={`ext-secret-${req.id}-${f.key}`}
                autoFocus={i === 0}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                aria-label={f.title}
                disabled={busy}
              />
              {f.description && req.fields.length > 1 && <FieldDescription>{f.description}</FieldDescription>}
            </Field>
          ))}
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto flex items-center gap-1.5 text-xs text-muted-foreground">
              <KeyRound className="size-3.5 shrink-0" />Kept in this browser. The model never sees it.
            </p>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => declineSecretRequest(req.id)}>Not now</Button>
            <Button type="submit" size="sm" disabled={!ready || busy}>{busy && <Spinner />} Save</Button>
          </div>
        </div>
      </div>
    </form>
  );
}
