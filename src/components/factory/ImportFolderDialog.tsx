import { useEffect, useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { canPickDirectory, fromDirectoryHandle, fromFileList, importFolder, MAX_BYTES, selected, totalBytes, type Picked } from "@/importDir";
import { openSource, useSourceDialog } from "@/ui/sources";
import { LogView, useLog } from "./GithubDialog";

const mib = (n: number) => (n < 2 ** 20 ? `${Math.max(1, Math.round(n / 1024))} KiB` : `${(n / 2 ** 20).toFixed(1)} MiB`);

/** Opens the folder picker (File System Access API, else <input webkitdirectory>), then the import dialog. */
export async function pickFolder() {
  if (canPickDirectory()) {
    try {
      const dir = await (window as any).showDirectoryPicker({ id: "v0id-import", mode: "read" });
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
  const last = useRef<Picked | undefined>(undefined);

  useEffect(() => {
    if (picked && picked !== last.current) {
      last.current = picked;
      setName(picked.name);
      setWithGit(false);
      setError(null);
      setPct(null);
      clear();
    }
  }, [picked]);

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
      <DialogContent className="gap-0 p-0 sm:max-w-[480px]">
        <DialogHeader className="px-6 pt-5 pb-4">
          <DialogTitle className="text-[15px]">Import folder</DialogTitle>
          <DialogDescription className="text-[13px]">Copied into a new project in this tab's Linux. Nothing leaves this computer.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 px-6 pb-5">
          {!picked ? (
            <Button variant="outline" className="w-full gap-2" onClick={() => void pickFolder()}>
              <FolderOpen className="size-3.5" /> Choose a folder
            </Button>
          ) : (
            <>
              <div className="rounded-lg border px-3 py-2.5 text-[13px]">
                <div className="flex items-center gap-2">
                  <FolderOpen className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{picked.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{files.length} files · {mib(bytes)}</span>
                </div>
                {picked.skipped.size > 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground">Skipping {[...picked.skipped.keys()].slice(0, 4).join(", ")}{picked.skipped.size > 4 ? ` and ${picked.skipped.size - 4} more` : ""}: Linux makes them itself.</p>
                )}
                {tooBig && <p className="mt-1 text-[11px] text-destructive">Over the {MAX_BYTES / 2 ** 20} MiB limit.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="import-name" className="text-[13px]">Project name</Label>
                <Input id="import-name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} className="h-8 text-[13px]" />
              </div>
              <div className="space-y-1.5">
                {picked.hasGit && (
                  <label className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={withGit} onChange={(e) => setWithGit(e.target.checked)} disabled={busy} className="accent-foreground" />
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
        </div>
        <DialogFooter className="border-t px-6 py-3.5">
          <Button variant="ghost" disabled={busy} onClick={() => openSource(null)}>Cancel</Button>
          <Button disabled={busy || !picked || !files.length || tooBig} onClick={() => void go()}>
            {busy && <Loader2 className="size-3.5 animate-spin" />} Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
