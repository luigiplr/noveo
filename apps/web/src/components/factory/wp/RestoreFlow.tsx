import { useEffect, useEffectEvent, useRef, useState } from "react";
import AlertTriangle from "lucide-react/icons/triangle-exclamation-point";
import ArrowLeft from "lucide-react/icons/arrow-left";
import Archive from "lucide-react/icons/archive";
import Check from "lucide-react/icons/check";
import Circle from "lucide-react/icons/circle";
import Upload from "lucide-react/icons/upload";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/ui/utils";
import { restoreIntoNewProject } from "@/wp/actions";
import { useHost } from "@/wp/host";
import type { PhpVersion, RestoreResult } from "@/wp/protocol";
import { PhpPicker } from "./PhpPicker";

const size = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 2 ** 20 ? `${Math.round(n / 2 ** 20)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export type StepState = "done" | "now" | "next";
export function Steps({ steps }: { steps: { label: string; state: StepState; note?: string }[] }) {
  return (
    <ol className="flex flex-col gap-1">
      {steps.map((s) => (
        <li key={s.label} className={cn("flex min-h-7 items-center gap-2.5 text-ui", s.state === "next" && "text-muted-foreground")}>
          {s.state === "done" ? <Check className="size-4 text-ok-text" strokeWidth={2.5} /> : s.state === "now" ? <Spinner className="size-4" /> : <Circle className="size-4" />}
          <span className="flex-1">{s.label}</span>
          {s.note && <span className="text-xs tabular-nums text-muted-foreground">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

export function Unsupported({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <p className="flex items-start gap-2 text-xs text-warn-text">
      <AlertTriangle className="mt-px size-3.5 shrink-0" />
      <span>{names.length === 1 ? "1 plugin needs a server" : `${names.length} plugins need a server`} and may not work here: {names.join(", ")}</span>
    </p>
  );
}

const STEPS = ["project", "site", "restore", "files", "done"] as const;
type Step = (typeof STEPS)[number];

/**
 * A backup into a new WordPress project: drop or choose the file, pick PHP, restore with each
 * step shown. The body and footer of a dialog, used by Restore a backup and by New project's
 * Backup file step (which passes `onBack`).
 */
export function RestoreFlow({ name, php: initialPhp, onBack, onClose, onBusy }: {
  name?: string;
  php: PhpVersion;
  onBack?: () => void;
  onClose: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [php, setPhp] = useState(initialPhp);
  const [skipUploads, setSkipUploads] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = step !== null && step !== "done";
  // The host's own progress while the backup goes in: a big database takes minutes.
  const restoring = useHost((s) => (step === "restore" && s.caption && s.fraction < 1 ? `${Math.round(s.fraction * 100)}%` : undefined));
  const reportBusy = useEffectEvent((b: boolean) => onBusy?.(b));
  useEffect(() => reportBusy(busy), [busy]);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setFile(f);
    setError(null);
    // A big backup is mostly uploads: leave them out unless asked.
    setSkipUploads(f.size > 400 * 2 ** 20);
  };

  async function go() {
    if (!file) return;
    setError(null);
    try {
      const title = name?.trim() || file.name.replace(/\.(zip|wpress|sql|gz|tgz|tar)$/gi, "") || "Restored site";
      setResult(await restoreIntoNewProject(title, file, { php, skipUploads, onStep: setStep }));
    } catch (e) {
      setError((e as Error).message);
      setStep(null);
    }
  }

  const at = step ? STEPS.indexOf(step) : -1;
  const state = (i: number): StepState => (at > i || step === "done" ? "done" : at === i ? "now" : "next");

  return (
    <>
      <DialogBody className="flex flex-col gap-4">
        {!file ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
            className={cn("flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl border-[1.5px] border-dashed px-5 py-9 text-center transition-colors", over && "border-foreground bg-accent")}
          >
            <Upload className="size-5 text-muted-foreground" />
            <span className="text-ui font-medium">Drop a backup here</span>
            <span className="text-xs text-muted-foreground">.zip, .wpress, .sql or .tar.gz</span>
            <Button variant="outline" size="sm" className="mt-1.5" onClick={() => input.current?.click()}>Choose file</Button>
            <input ref={input} type="file" hidden accept=".zip,.wpress,.sql,.gz,.tgz,.tar" onChange={(e) => pick(e.target.files?.[0])} />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-lg border p-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted"><Archive className="size-4" /></span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-ui font-medium">{file.name}</span>
                <span className="text-xs text-muted-foreground">{size(file.size)}{result?.wpVersion ? ` · WordPress ${result.wpVersion}` : ""}{result ? ` · ${result.tables} tables` : ""}</span>
              </span>
              {!step && (
                <Button variant="ghost" size="icon" className="size-7" aria-label="Choose another file" onClick={() => setFile(null)}>
                  <X className="size-4" />
                </Button>
              )}
            </div>
            {step ? (
              <Steps steps={[
                { label: "Make the project", state: state(0) },
                { label: "Start WordPress", state: state(1) },
                { label: "Move the database to SQLite", state: state(2), note: result ? `${result.tables} tables` : restoring },
                { label: "Copy the code into the project", state: state(3), note: result ? `${result.files.length} files` : undefined },
              ]} />
            ) : (
              <>
                <label className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span className="text-ui font-medium">Leave out uploads</span>
                    <span className="text-xs text-muted-foreground">Faster for big sites. Images won't show.</span>
                  </span>
                  <Switch checked={skipUploads} onCheckedChange={setSkipUploads} aria-label="Leave out uploads" />
                </label>
                <PhpPicker value={php} onChange={setPhp} />
              </>
            )}
            {result && <Unsupported names={result.unsupported} />}
          </>
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </DialogBody>
      <DialogFooter className="items-center">
        {step === "done" ? (
          <Button onClick={onClose}>Open site</Button>
        ) : (
          <>
            {onBack && (
              <Button variant="ghost" className="mr-auto" disabled={busy} onClick={onBack}>
                <ArrowLeft /> Back
              </Button>
            )}
            <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button disabled={busy || !file} onClick={() => void go()}>{busy && <Spinner />} Restore</Button>
          </>
        )}
      </DialogFooter>
    </>
  );
}
