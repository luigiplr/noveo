import { useEffect, useEffectEvent, useState } from "react";
import Check from "lucide-react/icons/check";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFactory } from "@/ui/factory";
import { codeFolders, createWordPressProject, pullLiveSite, pushToLiveSite, siteReady, updateWordPressSettings } from "@/wp/actions";
import { openWpDialog, useWpDialog } from "@/wp/dialogs";
import { DEFAULT_PHP, type RestoreResult } from "@/wp/protocol";
import type { LinkedSite } from "@/wp/connect";
import { ConnectSiteDialog } from "./ConnectSiteDialog";
import { NewProjectDialog } from "./NewProjectDialog";
import { RestoreFlow, Steps, Unsupported, type StepState } from "./RestoreFlow";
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

// --- Restore a backup ----------------------------------------------------------------------------
function RestoreDialog() {
  const d = useWpDialog();
  const open = d?.kind === "restore";
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) openWpDialog(null); }}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Restore a backup</DialogTitle>
          <DialogDescription>It stays in this browser. You're signed in as a new admin, so the backup's passwords don't matter.</DialogDescription>
        </DialogHeader>
        {/* Keyed so each opening starts with no file. */}
        {open && <RestoreFlow key="restore" name={d.name} php={d.php ?? DEFAULT_PHP} onBusy={setBusy} onClose={() => openWpDialog(null)} />}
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

  // Each time it opens, it starts over and lists the folders again.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setDone(null); setError(null); setBusy(false); setFolders(null); }
  }
  const slug = project?.wp?.slug;
  const ownFolder = useEffectEvent((list: string[]) => (slug ? list.find((f) => f === `plugins/${slug}` || f === `themes/${slug}`) : undefined));
  useEffect(() => {
    if (!open) return;
    void codeFolders().then((list) => {
      setFolders(list);
      setFolder(ownFolder(list) ?? list[0] ?? "");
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
