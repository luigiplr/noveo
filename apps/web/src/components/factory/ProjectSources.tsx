import { useEffect } from "react";
import Download from "lucide-react/icons/download";
import FolderDown from "lucide-react/icons/folder-down";
import Upload from "lucide-react/icons/upload";
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { canPickDirectory, downloadZip, saveToFolder } from "@/importDir";
import { useFactory } from "@/ui/factory";
import { openSource, useSourceDialog } from "@/ui/sources";
import { GithubMark } from "./GithubAccount";
import { lazyDialog, OnceOpen } from "./lazyDialog";
import { clearPendingLink, usePendingLink } from "@/plugins/deepLink";

// The GitHub and folder dialogs load the first time one opens (or when the tab is idle).
const GithubDialog = lazyDialog(() => import("./GithubDialog").then((m) => m.GithubDialog));
const ImportFolderDialog = lazyDialog(() => import("./ImportFolderDialog").then((m) => m.ImportFolderDialog));

const item = "gap-2 text-ui";

/** The project menu's Export submenu: to GitHub, a .zip, or a folder on this computer. (Starting
 *  from GitHub or a folder is in New project; the GitHub account is in Settings.) */
export function ProjectExportMenu({ run }: { run: (label: string, fn: () => Promise<void>) => Promise<void> }) {
  const name = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.name ?? "app");
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={item}>
        <Upload className="size-3.5 text-muted-foreground" /> Export
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-48">
        <DropdownMenuItem className={item} onPointerEnter={GithubDialog.preload} onFocus={GithubDialog.preload} onSelect={() => openSource({ kind: "push" })}>
          <GithubMark className="size-3.5" /> Push to GitHub…
        </DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => void run("zip", async () => { await downloadZip(name); })}>
          <Download className="size-3.5" /> Download as .zip
        </DropdownMenuItem>
        {canPickDirectory() && (
          <DropdownMenuItem className={item} onSelect={() => void run("save", async () => { await saveToFolder(); })}>
            <FolderDown className="size-3.5" /> Save to folder…
          </DropdownMenuItem>
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** The dialogs those items open; mounted once. */
export function ProjectSourcesDialogs() {
  const kind = useSourceDialog()?.kind;
  const link = usePendingLink();
  // Importing switches projects, so wait until the first project has finished opening.
  const ready = useFactory((s) => s.phase === "ready");
  useEffect(() => {
    if (link?.kind !== "github" || !ready) return;
    openSource({ kind: "import-github", repo: link.repo });
    clearPendingLink();
  }, [link, ready]);
  return (
    <>
      <OnceOpen open={!!kind && kind !== "folder"} preload={GithubDialog.preload}><GithubDialog /></OnceOpen>
      <OnceOpen open={kind === "folder"} preload={ImportFolderDialog.preload}><ImportFolderDialog /></OnceOpen>
    </>
  );
}
