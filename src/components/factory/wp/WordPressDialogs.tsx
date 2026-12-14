import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Archive, Check, Circle, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import { codeFolders, createWordPressProject, pullLiveSite, pushToLiveSite, restoreIntoNewProject, siteReady, updateWordPressSettings } from "@/wp/actions";
import { openWpDialog, useWpDialog } from "@/wp/dialogs";
import type { RestoreResult } from "@/wp/protocol";
import type { LinkedSite } from "@/wp/connect";
import { ConnectSiteDialog } from "./ConnectSiteDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { Spinner } from "@/components/ui/spinner";

/** Every WordPress dialog, mounted once (beside the project menu). */
export function WordPressDialogs() {
  return (
    <>
      <NewProjectDialog />
      <RestoreDialog />
      <ConnectFlow />
      <PushDialog />
    </>
  );
}

const size = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 2 ** 20 ? `${Math.round(n / 2 ** 20)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type StepState = "done" | "now" | "next";
function Steps({ steps }: { steps: { label: string; state: StepState; note?: string }[] }) {
  return (
    <ol className="flex flex-col gap-1">
      {steps.map((s) => (
        <li key={s.label} className={cn("flex min-h-7 items-center gap-2.5 text-ui", s.state === "next" && "text-muted-foreground")}>
          {s.state === "done" ? <Check className="size-4 text-ok-text" strokeWidth={2.5} /> : s.state === "now" ? <Spinner className="size-4" /> : <Circle className="size-4" />}
          <span className="flex-1">{s.label}</span>
          {s.note && <span className="text-xs text-muted-foreground">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

function Unsupported({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <p className="flex items-start gap-2 text-xs text-warn-text">
      <AlertTriangle className="mt-px size-3.5 shrink-0" />
      <span>{names.length === 1 ? "1 plugin needs a server" : `${names.length} plugins need a server`} and may not work here: {names.join(", ")}</span>
    </p>
  );
}

// --- Restore a backup ----------------------------------------------------------------------------
const RESTORE_STEPS = ["project", "site", "restore", "files", "done"] as const;
type RestoreStep = (typeof RESTORE_STEPS)[number];

function RestoreDialog() {
  const d = useWpDialog();
  const open = d?.kind === "restore";
  const [file, setFile] = useState<File | null>(null);
  const [skipUploads, setSkipUploads] = useState(false);
  const [step, setStep] = useState<RestoreStep | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = step !== null && step !== "done";

  useEffect(() => { if (open) { setFile(null); setStep(null); setResult(null); setError(null); setSkipUploads(false); } }, [open]);

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setFile(f);
    setError(null);
    // A big backup is mostly uploads: leave them out unless asked.
    setSkipUploads(f.size > 400 * 2 ** 20);
  };

  async function go() {
    if (!file || d?.kind !== "restore") return;
    setError(null);
    try {
      const name = d.name?.trim() || file.name.replace(/\.(zip|wpress|sql|gz|tgz|tar)$/gi, "") || "Restored site";
      setResult(await restoreIntoNewProject(name, file, { php: d.php, skipUploads, onStep: setStep }));
    } catch (e) {
      setError((e as Error).message);
      setStep(null);
    }
  }

  const at = step ? RESTORE_STEPS.indexOf(step) : -1;
  const state = (i: number): StepState => (at > i || step === "done" ? "done" : at === i ? "now" : "next");

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) openWpDialog(null); }}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Restore a backup</DialogTitle>
          <DialogDescription>It stays in this browser. You're signed in as a new admin, so the backup's passwords don't matter.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {!file ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
              className={cn("flex flex-col items-center gap-2.5 rounded-xl border-[1.5px] border-dashed px-5 py-9 text-center transition-colors", over && "border-foreground bg-accent")}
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
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-ui font-medium">{file.name}</span>
                  <span className="text-xs text-muted-foreground">{size(file.size)}{result?.wpVersion ? ` · WordPress ${result.wpVersion}` : ""}{result ? ` · ${result.tables} tables` : ""}</span>
                </span>
              </div>
              {step ? (
                <Steps steps={[
                  { label: "Make the project", state: state(0) },
                  { label: "Start WordPress", state: state(1) },
                  { label: "Move the database to SQLite", state: state(2), note: result ? `${result.tables} tables` : undefined },
                  { label: "Copy the code into the project", state: state(3), note: result ? `${result.files.length} files` : undefined },
                ]} />
              ) : (
                <label className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
                  <span className="flex flex-1 flex-col gap-0.5">
                    <span className="text-ui font-medium">Leave out uploads</span>
                    <span className="text-xs text-muted-foreground">Faster for big sites. Images won't show.</span>
                  </span>
                  <Switch checked={skipUploads} onCheckedChange={setSkipUploads} aria-label="Leave out uploads" />
                </label>
              )}
              {result && <Unsupported names={result.unsupported} />}
            </>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          {step === "done" ? (
            <Button onClick={() => openWpDialog(null)}>Open site</Button>
          ) : (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => openWpDialog(null)}>Cancel</Button>
              {file && <Button disabled={busy} onClick={() => void go()}>{busy && <Spinner />} Restore</Button>}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// --- Connect a live site, then pull it ---------------------------------------------------------
function ConnectFlow() {
  const d = useWpDialog();
  const [pulling, setPulling] = useState<{ site: string; step: string; error?: string; result?: RestoreResult } | null>(null);
  const open = d?.kind === "connect" && !pulling;

  async function linked(link: LinkedSite) {
    if (d?.kind !== "connect") return;
    const want = d;
    setPulling({ site: link.site, step: "project" });
    try {
      if (want.newProject) {
        await createWordPressProject(want.name || new URL(link.site).hostname, "live", want.php, { site: link.site });
        await siteReady();
      } else {
        await updateWordPressSettings({ site: link.site });
      }
      const result = await pullLiveSite(link.site, (step) => setPulling((p) => (p ? { ...p, step } : p)));
      setPulling((p) => (p ? { ...p, step: "done", result } : p));
    } catch (e) {
      setPulling((p) => (p ? { ...p, error: (e as Error).message } : p));
    }
  }

  const order = ["project", "files", "database", "restore", "done"];
  const at = pulling ? order.indexOf(pulling.step) : -1;
  const st = (i: number): StepState => (pulling?.step === "done" || at > i ? "done" : at === i ? (pulling?.error ? "next" : "now") : "next");
  const host = pulling ? new URL(pulling.site).hostname : "";

  return (
    <>
      <ConnectSiteDialog open={open} onOpenChange={(o) => { if (!o) openWpDialog(null); }} onLinked={(s) => void linked(s)} />
      <Dialog open={!!pulling} onOpenChange={(o) => { if (!o && (pulling?.step === "done" || pulling?.error)) { setPulling(null); openWpDialog(null); } }}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Copying {host}</DialogTitle>
            <DialogDescription>Straight from your site to this browser. Uploads stay on your site.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Steps steps={[
              { label: "Make the project", state: st(0) },
              { label: "Download the code", state: st(1) },
              { label: "Download the database", state: st(2) },
              { label: "Move it to SQLite", state: st(3), note: pulling?.result ? `${pulling.result.tables} tables` : undefined },
            ]} />
            {pulling?.result && <Unsupported names={pulling.result.unsupported} />}
            {pulling?.error && <p className="text-xs text-destructive">{pulling.error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button disabled={!(pulling?.step === "done" || pulling?.error)} onClick={() => { setPulling(null); openWpDialog(null); }}>
              {pulling?.error ? "Close" : pulling?.step === "done" ? "Open site" : <><Spinner /> Copying</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// --- Push to the live site -------------------------------------------------------------------
function PushDialog() {
  const d = useWpDialog();
  const open = d?.kind === "push";
  const project = useFactory((s) => s.projects.find((p) => p.id === s.projectId));
  const site = project?.wp?.site;
  const [folders, setFolders] = useState<string[] | null>(null);
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ backup: string | null; files: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDone(null); setError(null); setBusy(false); setFolders(null);
    void codeFolders().then((list) => {
      setFolders(list);
      const slug = project?.wp?.slug;
      const own = slug ? list.find((f) => f === `plugins/${slug}` || f === `themes/${slug}`) : undefined;
      setFolder(own ?? list[0] ?? "");
    }).catch((e) => setError((e as Error).message));
  }, [open]);

  async function go() {
    if (!site || !folder) return;
    setBusy(true); setError(null);
    try { setDone(await pushToLiveSite(site, folder)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const host = site ? new URL(site).hostname : "";
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) openWpDialog(null); }}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Push to {host}</DialogTitle>
          <DialogDescription>Replaces one folder on your live site. Your site keeps a copy of it first.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {done ? (
            <p className="flex items-center gap-2 text-ui"><Check className="size-4 text-ok-text" /> Sent {done.files} files to {host}</p>
          ) : (
            <Select value={folder} onValueChange={setFolder} disabled={busy || !folders?.length}>
              <SelectTrigger className="h-9 w-full font-mono text-xs" aria-label="Folder">
                <SelectValue placeholder={folders ? "No plugin or theme folders" : "Looking for folders"} />
              </SelectTrigger>
              <SelectContent>
                {folders?.map((f) => <SelectItem key={f} value={f} className="font-mono text-xs">{f}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {!done && <p className="text-xs text-muted-foreground">Posts, orders and settings on the live site stay as they are.</p>}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </DialogBody>
        <DialogFooter>
          {done ? <Button onClick={() => openWpDialog(null)}>Done</Button> : (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => openWpDialog(null)}>Cancel</Button>
              <Button disabled={busy || !folder || !site} onClick={() => void go()}>{busy && <Spinner />} Push</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
