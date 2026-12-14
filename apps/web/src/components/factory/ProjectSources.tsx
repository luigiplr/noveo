import { Download, FolderDown, Upload } from "lucide-react";
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { canPickDirectory, downloadZip, saveToFolder } from "@/importDir";
import { useFactory } from "@/ui/factory";
import { openSource } from "@/ui/sources";
import { GithubMark } from "./GithubAccount";
import { GithubDialog } from "./GithubDialog";
import { ImportFolderDialog } from "./ImportFolderDialog";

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
        <DropdownMenuItem className={item} onSelect={() => openSource({ kind: "push" })}>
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
  return (
    <>
      <GithubDialog />
      <ImportFolderDialog />
    </>
  );
}
