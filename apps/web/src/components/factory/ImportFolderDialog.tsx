import { useState } from "react";
import FolderOpen from "lucide-react/icons/folder-open";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { canPickDirectory, fromDirectoryHandle, fromFileList, importFolder, MAX_BYTES, selected, totalBytes, type Picked } from "@/importDir";
import { openSource, useSourceDialog } from "@/ui/sources";
import { LogView, useLog } from "./GithubDialog";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/checkbox";

const mib = (n: number) => (n < 2 ** 20 ? `${Math.max(1, Math.round(n / 1024))} KiB` : `${(n / 2 ** 20).toFixed(1)} MiB`);

/** Opens the folder picker (File System Access API, else <input webkitdirectory>), then the import dialog. */
export async function pickFolder() {
  if (canPickDirectory()) {
    try {
      // Chromium only, so not in TypeScript's DOM types.
      const picker = window as unknown as { showDirectoryPicker(o: { id: string; mode: "read" }): Promise<FileSystemDirectoryHandle> };
      const dir = await picker.showDirectoryPicker({ id: "v0id-import", mode: "read" });
      openSource({ kind: "folder", picked: await fromDirectoryHandle(dir) });
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") console.warn("[import]", e);
    }
    return;
  }
  const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
  input.setAttribute("webkitdirectory", "");
  input.onchange = () => { if (input.files?.length) openSource({ kind: "folder", picked: fromFileList(input.files) }); };
  input.click();
}

/** "Import folder": a folder on this computer as a new project. */
export function ImportFolderDialog() {
  const d = useSourceDialog();
  const picked = d?.kind === "folder" ? d.picked : undefined;
  const open = d?.kind === "folder";
  const [name, setName] = useState("");
  const [withGit, setWithGit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { lines, log, clear } = useLog();
  // Another folder: start over with its name.
  const [last, setLast] = useState<Picked | undefined>(undefined);
  if (picked && picked !== last) {
    setLast(picked);
    setName(picked.name);
    setWithGit(false);
    setError(null);
    setPct(null);
    clear();
  }

  const files = picked ? selected(picked, withGit) : [];
  const bytes = totalBytes(files);
  const tooBig = bytes > MAX_BYTES;

  async function go() {
    if (!picked) return;
    setBusy(true); setError(null);
    try {
      await importFolder(picked, { name: name.trim() || picked.name, withGit, install: false, log, progress: (a, b) => setPct(b ? Math.round((100 * a) / b) : 100) });
      openSource(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) openSource(null); }}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Import folder</DialogTitle>
          <DialogDescription>Copied into a new project in this tab's Linux. Nothing leaves this computer.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {!picked ? (
            <Button variant="outline" className="w-full gap-2" onClick={() => void pickFolder()}>
              <FolderOpen className="size-3.5" /> Choose a folder
            </Button>
          ) : (
            <>
              <div className="rounded-lg border px-3 py-2.5 text-ui">
                <div className="flex items-center gap-2">
                  <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{picked.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{files.length} files · {mib(bytes)}</span>
                </div>
                {picked.skipped.size > 0 && (
                  <p className="mt-1 text-2xs text-muted-foreground">Skipping {[...picked.skipped.keys()].slice(0, 4).join(", ")}{picked.skipped.size > 4 ? ` and ${picked.skipped.size - 4} more` : ""}: Linux makes them itself.</p>
                )}
                {tooBig && <p className="mt-1 text-2xs text-destructive">Over the {MAX_BYTES / 2 ** 20} MiB limit.</p>}
              </div>
              <Field>
                <FieldLabel htmlFor="import-name">Project name</FieldLabel>
                <Input id="import-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-8 text-ui" />
              </Field>
              <div className="space-y-1.5">
                {picked.hasGit && (
                  <label className="flex items-center gap-2 text-ui">
                    <Checkbox checked={withGit} onCheckedChange={(v) => setWithGit(v === true)} disabled={busy} />
                    Keep its git history (.git)
                  </label>
                )}
              </div>
            </>
          )}
          {busy && pct !== null && pct < 100 && (
            <div className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-foreground transition-[width]" style={{ width: `${pct}%` }} /></div>
          )}
          <LogView lines={lines} error={error} />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => openSource(null)}>Cancel</Button>
          <Button disabled={busy || !picked || !files.length || tooBig} onClick={() => void go()}>
            {busy && <Spinner />} Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
